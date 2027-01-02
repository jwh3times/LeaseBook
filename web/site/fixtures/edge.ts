import { createHash } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

// Which service answers each hostname. `redirect` stands for an account-level www rule,
// which runs before any Worker and copies the path and query.
export interface Routing {
  website: string[];
  application: string[];
  redirect: boolean;
}
export const beforeSwitch: Routing = {
  website: [],
  application: ['leasebook.io/*'],
  redirect: true,
};
export const afterSwitch: Routing = {
  website: ['leasebook.io/*', 'www.leasebook.io/*'],
  application: [],
  redirect: false,
};

const www = 'www.leasebook.io/*';
const script = (body: string) => `export default { async fetch(request, env) { ${body} } }`;
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The real website Worker and its built assets beside stand-ins for the previous application and
// the independent demo. Nothing here leaves the machine.
export function edge(initial: Routing, secure = false) {
  // Every request that got as far as customer books, and every request the demo saw.
  const books: string[] = [];
  const demo: { url: string; cookie: string | null; referrer: string | null }[] = [];
  // What the demo holds. A test can change any part to show that the evidence would notice.
  const state = {
    binding: 'demo-binding',
    revision: 'demo--synthetic',
    access: 'sign-in required',
    books: [{ id: 1, amount: '1250.00' }],
    jobs: 'nightly sweep succeeded',
    statement: 'Synthetic statement for October',
  };

  const options = (routing: Routing) =>
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      https: secure,
      workers: [
        {
          name: 'unrouted',
          modules: true,
          script: script(`return new Response('No destination', { status: 530 });`),
        },
        {
          // The local runtime sends a hostname route straight to a Worker's script and skips its
          // assets. A service binding goes through the asset router, as hosted traffic does.
          name: 'website-route',
          modules: true,
          routes: routing.website.filter((route) => !(routing.redirect && route === www)),
          script: script(`return env.WEBSITE.fetch(request);`),
          serviceBindings: { WEBSITE: 'website' },
        },
        {
          name: 'website',
          modules: ['site/worker.mjs', 'site/delivery.mjs'].map((path) => ({
            type: 'ESModule' as const,
            path,
          })),
          compatibilityDate: '2026-06-01',
          durableObjects: { Limit: 'Limit', Delivery: 'Delivery' },
          bindings: { OPEN: 'yes' },
          assets: {
            directory: 'site/dist',
            binding: 'ASSETS',
            routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
          },
        },
        {
          name: 'redirect',
          modules: true,
          routes: routing.redirect ? [www] : [],
          script: script(
            `const { pathname, search } = new URL(request.url);
             return Response.redirect('https://leasebook.io' + pathname + search, 301);`,
          ),
        },
        {
          name: 'application',
          modules: true,
          routes: routing.application,
          script: script(`return env.BOOKS.fetch(request);`),
          serviceBindings: {
            BOOKS: (request: Request) => {
              books.push(request.url);
              return new Response('Previous application');
            },
          },
        },
        {
          name: 'demo',
          modules: true,
          routes: ['demo.leasebook.io/*'],
          script: script(`return env.DEMO.fetch(request);`),
          serviceBindings: {
            DEMO: (request: Request) => {
              const { pathname } = new URL(request.url);
              if (pathname === '/evidence')
                return Response.json({
                  ...state,
                  books: sha(state.books),
                  statement: sha(state.statement),
                });
              demo.push({
                url: request.url,
                cookie: request.headers.get('cookie'),
                referrer: request.headers.get('referer'),
              });
              return new Response('Demo sign-in', { headers: { 'Content-Type': 'text/html' } });
            },
          },
        },
      ],
    });

  const mf = new Miniflare(options(initial));
  const visit = (url: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    mf.dispatchFetch('https://' + url, { ...init, redirect: 'manual' });
  return {
    books,
    demo,
    state,
    visit,
    ready: mf.ready,
    route: (routing: Routing) => mf.setOptions(options(routing)),
    evidence: async (): Promise<Record<string, string> | null> => {
      const response = await visit('demo.leasebook.io/evidence');
      return response.ok ? ((await response.json()) as Record<string, string>) : null;
    },
    dispose: () => mf.dispose(),
  };
}
