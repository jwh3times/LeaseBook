import worker, { Limit as Base } from '../worker.mjs';
export { Delivery } from '../delivery.mjs';

export class Limit extends Base {
  constructor(state, env) {
    super(
      state,
      env.FAIL
        ? {
            ...env,
            INBOX: {
              async send() {
                throw new Error('offline');
              },
            },
          }
        : env,
    );
  }
}

export default {
  ...worker,
  async queue(batch, env) {
    await env.SINK.fetch('https://sink/', {
      method: 'POST',
      body: JSON.stringify(batch.messages.map((message) => message.body)),
    });
  },
};
