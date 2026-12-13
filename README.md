# Base Rider

**Drive the market. Ride it on Base.**

A racing, surfing and rhythm game on live tokenized stock prices. Practice is free and needs no wallet. Live, the right lane buys a small capped amount of a Coinbase tokenized stock (TSLAc, GOOGLc, MSTRc, NFLXc) with USDC, and the centre or left lane sells it back. Spot only, no short. Riders sign in with Base (Base Account, `@base-org/account`). Before each ride they approve one USDC spend permission, limited to the ride budget and the ride window, for the Base Account's Sub Account (the ride account). During the ride that Sub Account sends each lane's swap (budget pull, exact approval and LI.FI swap in one simulated batch) with no popups. After the ride everything goes home to the Base Account and the permission is revoked. Other browser wallets can fund and withdraw, but cannot ride.

- **Live app:** https://base-rider-iota.vercel.app
- **Quest:** Base Stocks Maxxing (Programmable Stock Markets)
- **Licence:** AGPL-3.0

## What is new during the quest

The Base trade leg (LI.FI quotes with a router check, exact-amount approvals, size and slippage caps, a pre-send simulation), live pool data for the four stocks, the Base look, and a server-side block on live trading from the US and unknown countries.

## What was already there

The game engine, the three worlds and most of the interface come from the author's earlier Monad Rider (github.com/toteonsol/monadrider) and Solana Rider (github.com/toteonsol/solanarider).

## Run it

```
npm install
npm run dev
```

Not financial advice. Not affiliated with or endorsed by Base or Coinbase.
