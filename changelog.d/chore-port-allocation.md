### Changed

- The local Vite dev server (`5373`) now runs with `strictPort`, and `npm run preview` is pinned to `4373` with `strictPort`: a port another local project already holds is an error at start instead of a silent move to the next free port, which Playwright's `baseURL` and the README Port map would not follow. The README Port map lists the preview port and the Stripe sandbox probe listener (`4242`), and describes LeaseBook's ports as its slot in a shared local allocation, with new local ports taken from the block `41200`–`41299`.
