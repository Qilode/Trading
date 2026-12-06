#!/usr/bin/env python3
"""Verify the read-only SyntX bridge against the local MT5 terminal.

Requires: MetaTrader5 Python package and a running MetaTrader 5 terminal with a
logged-in account. Reads quotes/history only; never places orders.
"""

import json
import subprocess
import sys
import time
from pathlib import Path

BRIDGE = Path(__file__).with_name('syntrix_bridge.py')


class Bridge:
    def __init__(self):
        self.proc = subprocess.Popen(
            [sys.executable, str(BRIDGE)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )

    def call(self, command, **params):
        self.proc.stdin.write(json.dumps({'id': 1, 'cmd': command, 'params': params}) + '\n')
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            error = self.proc.stderr.read()[:500]
            raise RuntimeError(f'MT5 bridge closed: {error}')
        response = json.loads(line)
        if not response.get('ok'):
            raise RuntimeError(response.get('error', 'Unknown MT5 bridge error'))
        return response['data']

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()


def main() -> int:
    if not BRIDGE.exists():
        print(f'FAIL bridge not found: {BRIDGE}')
        return 1

    bridge = Bridge()
    try:
        status = bridge.call('status')
        if status.get('reason') != 'ready' or not status.get('terminal', {}).get('connected'):
            print(f"FAIL MT5 is not ready: {status.get('reason')} / {status.get('terminal')}")
            return 1
        print(f"PASS  MT5 connected: {status['terminal']['name']} build {status['terminal']['build']}")
        print(f"PASS  account: {status['account']['server'] if status['account'] else 'none'}")

        symbols = bridge.call('symbols')['symbols']
        if len(symbols) < 30:
            print(f'FAIL expected at least 30 SyntX symbols, got {len(symbols)}')
            return 1
        print(f"PASS  SyntX symbols: {len(symbols)} across {len({s['family'] for s in symbols})} families")

        sample = next((s for s in symbols if s['symbol'] == 'FX Vol 20'), symbols[0])
        quote = bridge.call('quote', symbol=sample['symbol'])
        if not (quote['bid'] > 0 and quote['ask'] >= quote['bid'] > 0 and quote['last'] > 0):
            print(f"FAIL bad quote for {sample['symbol']}: {quote}")
            return 1
        print(f"PASS  quote {sample['symbol']}: {quote['last']:.5f} (bid {quote['bid']:.5f} / ask {quote['ask']:.5f})")

        candles = bridge.call('candles', symbol=sample['symbol'], timeframe='1m', limit=120)['candles']
        if len(candles) < 100:
            print(f'FAIL expected at least 100 one-minute candles, got {len(candles)}')
            return 1
        age = time.time() - candles[-1]['time']
        if age > 900:
            print(f'FAIL latest candle is {age:.0f}s old; MT5 history may be stale')
            return 1
        print(f"PASS  candles {sample['symbol']} 1m: {len(candles)} bars, latest {age:.0f}s old")

        print('PASS  SyntX bridge verified (read-only, no orders sent)')
        return 0
    except Exception as exc:
        print(f'FAIL {exc}')
        return 1
    finally:
        bridge.close()


if __name__ == '__main__':
    raise SystemExit(main())