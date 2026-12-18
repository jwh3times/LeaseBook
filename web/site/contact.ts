interface Turnstile {
  render(target: string, options: Record<string, unknown>): string;
  remove(id: string): void;
}
declare const turnstile: Turnstile;

async function loadChallenge() {
  if (typeof turnstile !== 'undefined') return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const timer = window.setTimeout(fail, 10000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('Challenge unavailable'));
    }
    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

function enable(contact: HTMLElement) {
  const template = contact.querySelector('template')!;
  template.replaceWith(template.content.cloneNode(true));
  const form = contact.querySelector('form')!;
  const button = form.querySelector('button')!;
  const status = contact.querySelector<HTMLElement>('[role=status]')!;
  let token = '';
  let widget: string | undefined;
  function announce(text: string) {
    status.textContent = text;
    status.focus();
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  async function submit() {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Sending…';
    const fields = Object.fromEntries(new FormData(form));
    const body = JSON.stringify({ ...fields, token });
    token = '';
    if (widget !== undefined) {
      turnstile.remove(widget);
      widget = undefined;
    }
    try {
      const response = await fetch('/api/walkthrough', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 202) {
        const { reference } = (await response.json()) as { reference: unknown };
        if (typeof reference !== 'string' || !reference) throw new Error();
        form.remove();
        announce(
          'Request received. Reference ' + reference + '. We aim to reply within one business day.',
        );
        return;
      }
      if (response.status === 403) {
        const { siteKey } = (await response.json()) as { siteKey: unknown };
        if (typeof siteKey !== 'string') throw new Error();
        announce('Complete the security check and try again.');
        await loadChallenge();
        widget = turnstile.render('#challenge', {
          sitekey: siteKey,
          action: 'walkthrough',
          size: 'flexible',
          'response-field': false,
          callback: (value: string) => {
            token = value;
            announce('Security check complete. Try again.');
          },
          'expired-callback': () => {
            token = '';
            announce('Security check expired. Try again.');
          },
          'error-callback': () => {
            token = '';
            announce('Security check unavailable. Try again or email us directly.');
            return true;
          },
        });
      } else if (response.status === 400) {
        announce(
          'Check the required fields and business email. Use plain text without tenant or financial details.',
        );
      } else if (response.status === 429) {
        announce('Too many requests. Please try later or email us directly.');
      } else throw new Error();
    } catch {
      announce('We couldn’t confirm receipt. Try again or email us directly.');
    } finally {
      button.disabled = false;
      button.textContent = 'Try again';
    }
  }
}

const contact = document.querySelector<HTMLElement>('#contact[data-open=yes]');
if (contact) enable(contact);
