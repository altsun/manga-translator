# Deploy the fork with Firebase Hosting

The workflow publishes only from `altsun/manga-translator:fork-main`, by manual
dispatch. It does not publish from `main`, on pushes, or from pull requests.
Use an independent Firebase project and initialize its **default Hosting site**.
Never use the upstream project, site or credentials. The tracked Firebase
config has no default project or site.

1. In GitHub, create the environment `fork-hosting`. Set the environment
   variable `FORK_FIREBASE_PROJECT_ID` to your Firebase **Project ID**.
2. Add `FORK_FIREBASE_SERVICE_ACCOUNT` as an environment secret, using a
   dedicated service account from that exact project with the
   [permissions required by the Firebase Hosting Action](https://github.com/FirebaseExtended/action-hosting-deploy/blob/500ac625ca2dd40cbd15f7659af953801858032a/docs/service-account.md).
   Never paste the JSON into chat or commit it.
3. After merging into `fork-main`, choose **Publish fork to Firebase Hosting**
   in GitHub Actions, select `fork-main`, and run it when ready to publish.
   Leave the inherited Firebase secret unset on the mirror branch `main`.

The deploy stages only `index.html` and regular `src/*.js` / `src/*.css`
files. COOP/COEP headers stay enabled for threaded WASM.

## Verification

Run `node verification/fork-hosting/check.mjs` on Linux. The bounded model
exhausts repository, event, ref, project and credential-project classes:
960 states, exactly one permitted synthetic combination. The checker also
runs the real staging code and checks headers, file allowlisting, existing
output and symlink rejection. It uses no account credentials or network.
This does not verify IAM, site ownership, external asset CORS or a live
deploy. On first launch, check both response headers and open the application.
