# Contributing to AssetFlow

Thank you for contributing!

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies with `npm install` and generate the Prisma client with `npm run db:generate`.
3. Make sure your changes pass:
   - `npm run build -w backend`
   - `npm run build -w frontend`
   - `npm test`
4. Never commit `.env`, SQLite `.db` files, uploaded files, or credentials.
5. Open a clear pull request describing what changed and how it was tested.
