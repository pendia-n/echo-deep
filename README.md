# Echo Deep

Echo Deep is a procedural submarine survival game for mobile and desktop browsers. The original Echo Dive prototype in `~/mvp/game-demo/echodive` supplied the seeded trench, sonar and depth-tier creature design.

- Tap the water, use the helm, or use the arrow keys or WASD to set a persistent course.
- Stop with the top-right control or X. Scan with Sonar or Space.
- A wall strike removes 25% hull. Creature collision damage increases with tier.
- Launching costs 5 Balagan tokens. Every completed ten minutes of active survival grants 10 tokens.

## Development

Install dependencies, then run `npm run dev` for the browser UI or `npm run build` for the Worker and assets. Authenticated play needs the Balagan and Balagan Game Wallet service bindings. The Durable Object stores each player's run and validates steering inputs against the deterministic physics and server time, then uses the private wallet service for entry and awards.

For production, build and deploy with the global Wrangler CLI:

```sh
npm run build
wrangler deploy --config dist/echo_deep/wrangler.json
```
