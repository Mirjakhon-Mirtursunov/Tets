# Crownfall third-party notices

[Full license texts and attributions](public/licenses/NOTICES.txt) accompany the checked-in source. Vite copies the file into `dist/licenses/NOTICES.txt` on every production build. Keep the licenses directory with the deployed site. Players can read the notices at `/licenses/NOTICES.txt` on the game host.

## Browser content

| Component | Use in Crownfall | Notice |
| --- | --- | --- |
| Alegreya Sans and Cinzel, both Fontsource 5.3.1 | Locally served Latin font files | SIL Open Font License 1.1 including the authors' notices for both families |
| Lucide 1.94.0 | Command and navigation icons | ISC plus the included MIT terms for icons derived from Feather |
| Phaser 3.90.0 and EventEmitter3 5.0.4 | Battlefield rendering and input | MIT plus the notices for components embedded in Phaser |
| Socket.IO Client 4.8.4, Socket.IO Parser 4.2.8, Engine.IO Client 6.6.9, Engine.IO Parser 5.2.3, component-emitter 3.1.2 | Game networking | MIT |
| Vite 7.3.8 | Browser loading helpers | MIT |

The embedded Phaser notices include Earcut, Simplify.js and Matter.js. The notices file also records attribution comments from the Phaser and Engine.IO sources. The game art in `public/art`, procedural scenery and synthesized audio are separate from the dependencies listed here.

## Host and development tools

Part III of the notices records the Node runtime stack, including Socket.IO Server, Engine.IO, sirv, tsx and their runtime libraries. Shared components such as the packet parsers appear in Part II. The locked npm dependency tree also contains development tools and platform-specific packages, including TypeScript, Vitest, Playwright and native esbuild binaries. Their version and license metadata are in `package-lock.json`. The game's browser distribution excludes the Node host, development tools and test browsers.

## Maintenance

- Use `npm ci` to reproduce the package versions. Compare `npm ls --omit=dev --all` with the notices after a dependency update.
- Copy the installed package license text, including copyright lines and additional notices. Both font licenses are in `node_modules/@fontsource/<family>/LICENSE`. Lucide's `LICENSE` includes its Feather attribution.
- For Phaser, check `LICENSE.md`, the comment blocks in `src/geom/polygon/Earcut.js` and `src/geom/polygon/Simplify.js`, and `src/physics/matter-js/lib/license.js`. Review bundled components for changes after a version upgrade.
- The locked sirv and @polka/url packages identify the MIT license and Luke Edwards in their README files. Their entries retain those credits with the MIT permission text from the same author's mrmime package.
- After `npm run build`, compare `public/licenses/NOTICES.txt` with `dist/licenses/NOTICES.txt`. Check that the deployed path returns the notice text.
