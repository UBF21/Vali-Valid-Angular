# Release checklist

1. Publish `vali-valid` (the core package) to npm first — this adapter's `peerDependencies`
   requires `>=4.3.0`, and a user installing this package needs a matching core version
   available on the registry.
2. In `package.json`, change `devDependencies.vali-valid` from `"file:../Vali-Valid"` to the
   real published semver range (e.g. `"^4.3.0"`).
3. Run `npm install` to pick up the real published package, then re-run the full gate:
   `npx tsc --noEmit && npm run test:coverage && npm run build`.
4. `npm publish`.
5. Revert `devDependencies.vali-valid` back to `"file:../Vali-Valid"` for local development.
