# CPSTL IMS: web app

The React app for the CPSTL Inventory Management System. It talks to the API in `../backend`.

```bash
npm install
npm run dev      # http://localhost:5173, forwards /api to http://localhost:4000
npm run build    # production files in dist/
```

If the API runs on another port, start the app with `API_URL=http://localhost:<port> npm run dev`.

Setup for the whole project, including the database, is in the [main README](../README.md). How the system works is in [project.md](../project.md).

Where things are:

- `src/pages/`: one file per screen. `dashboards/` has a dashboard per role and `counter/` is the Counter's phone app.
- `src/components/`: shared pieces such as `ui.tsx` (buttons, tables, windows), the layout and the workflow windows.
- `src/lib/`: the API client, login state and formatting helpers.

Global styles go in `src/index.css`. Each component keeps its own styles in a `.css` file beside it, and inline styles are only for values that change at runtime.
