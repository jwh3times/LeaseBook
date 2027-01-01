### Security

- Pin two development-only npm packages to patched releases that their parent packages hold back:
  `ws` to 8.23.4 under `miniflare`, and `js-yaml` to 4.3.3 in the API client generator. Both fix
  high-severity denial-of-service advisories. Neither package ships in the application.
