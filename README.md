# Sentra AI Landing (React)

React + Vite + Tailwind recreation of the Sentra AI / Maya marketing landing page.

## Run

```bash
cd sentra-web
npm install
npm run dev
```

## Routes

- `/` — landing page
- `/payments` — placeholder for future checkout / BE
- `/privacy-policy` — privacy stub
- `/accessibility` — accessibility stub
- `/terms` — terms of use and payment (payment, cancellation and refunds)
- `/cancel-transaction` — transaction cancellation form (reaches the support desk as a marked lead)

## Notes

- Assets live in `public/assets` (copied from the WordPress backup / live site).
- Contact form is UI-only for now; wire to your backend later.
- Product name, persona name and site domain live only in `src/constants/brand.ts`: translations use `{{brand}}` / `{{siteDomain}}` (i18next default variables) and `$t(meta.persona)` (Hebrew and Arabic spell the persona locally), `index.html` and `public/app` pages use `%BRAND_NAME%` / `%PERSONA_NAME%` (filled by `vite.config.ts`).
- Payment values (processor, cancellation fee, card-statement descriptor) live in `src/constants/billing.ts`; the backend URL in `src/constants/backend.ts`.
- Colors: use the `sentra-*` theme tokens from `src/index.css` (e.g. `text-sentra-blue`), not hex values.
- Company identity (legal name, registration, addresses) lives in `src/constants/support.ts`.
- Design tokens follow the original Elementor palette (`#050a14`, `#139bff`, Heebo/Inter).
