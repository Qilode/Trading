#!/usr/bin/env python3
"""Read-only SyntX data bridge for AXIOM Terminal.

Attaches to the MetaTrader 5 terminal the user is already logged into and exposes
quotes, symbol metadata and historical candles over newline-delimited JSON.

This helper never places orders and never reads account credentials. It is a
deliberately small, single-purpose bridge: status, symbols, quote, candles.
"""

import datetime as dt
import json
import sys
import time

try:
    import MetaTrader5 as mt5
except Exception as exc:  # pragma: no cover - depends on the host Python
    mt5 = None
    IMPORT_ERROR = exc
else:
    IMPORT_ERROR = None

UTC = dt.timezone.utc
MT5_TF = {
    '1m': mt5.TIMEFRAME_M1 if mt5 is not None else 1,
    '5m': mt5.TIMEFRAME_M5 if mt5 is not None else 5,
    '15m': mt5.TIMEFRAME_M15 if mt5 is not None else 15,
    '30m': mt5.TIMEFRAME_M30 if mt5 is not None else 30,
    '1h': mt5.TIMEFRAME_H1 if mt5 is not None else 16385,
    '4h': mt5.TIMEFRAME_H4 if mt5 is not None else 16388,
    '1d': mt5.TIMEFRAME_D1 if mt5 is not None else 16408,
    '1w': mt5.TIMEFRAME_W1 if mt5 is not None else 32793,
    '1M': mt5.TIMEFRAME_MN1 if mt5 is not None else 32769,
}
SECONDS = {'1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2592000}
FAMILIES = (
    'FX Vol', 'SFX Vol', 'PainX', 'GainX', 'FlipX', 'SwitchX', 'BreakX',
    'TrendX', 'PlusX', 'FiboX', 'QuadX', 'MAX PainX', 'MAX GainX',
)
MAX_SYNTAX_CHECK = ('MAX PainX', 'MAX GainX')


def send(payload):
    sys.stdout.write(json.dumps(payload, separators=(',', ':'), default=str) + '\n')
    sys.stdout.flush()


def ensure():
    if mt5 is None:
        raise RuntimeError(
            'The MetaTrader5 Python package is not installed. Install it with: '
            'py -m pip install MetaTrader5'
        )
    if not mt5.initialize():
        code, message = mt5.last_error()
        raise RuntimeError(f'MetaTrader 5 is not running or is not ready ({code}): {message}')


def is_synt(symbol):
    name = (symbol.name or '')
    path = (symbol.path or '').lower().replace('/', '\\')
    if path.startswith('synthetics\\'):
        return True
    return any(name.startswith(prefix) for prefix in MAX_SYNTAX_CHECK) or any(
        name.startswith(prefix) for prefix in FAMILIES if not name.startswith('MAX ')
    )


def family_of(name):
    for prefix in MAX_SYNTAX_CHECK:
        if name.startswith(prefix):
            return 'max' if 'Pain' in prefix else 'maxgain'
    for prefix in FAMILIES:
        if name.startswith(prefix):
            if prefix == 'FX Vol':
                return 'fx'
            if prefix == 'SFX Vol':
                return 'sfx'
            if prefix == 'PainX':
                return 'pain'
            if prefix == 'GainX':
                return 'gain'
            if prefix == 'FlipX':
                return 'flip'
            if prefix == 'SwitchX':
                return 'switch'
            if prefix == 'BreakX':
                return 'break'
            if prefix == 'TrendX':
                return 'trend'
            if prefix == 'PlusX':
                return 'plus'
            if prefix == 'FiboX':
                return 'fibo'
            if prefix == 'QuadX':
                return 'quad'
    return 'other'


def num(value, default=0.0):
    try:
        out = float(value)
        return out if out == out and abs(out) != float('inf') else default
    except (TypeError, ValueError):
        return default


def symbol_payload(symbol):
    open_price = num(getattr(symbol, 'session_open', 0))
    bid = num(symbol.bid)
    ask = num(symbol.ask)
    last = num(symbol.last) or ((bid + ask) / 2 if bid and ask else bid)
    change = num(getattr(symbol, 'price_change', 0))
    if not change and open_price:
        change = bid - open_price
    return {
        'symbol': symbol.name,
        'description': symbol.description or '',
        'family': family_of(symbol.name or ''),
        'digits': int(symbol.digits or 0),
        'point': num(symbol.point),
        'tickSize': num(getattr(symbol, 'trade_tick_size', 0)) or num(symbol.point),
        'volumeMin': num(getattr(symbol, 'volume_min', 0)),
        'volumeStep': num(getattr(symbol, 'volume_step', 0)),
        'volumeMax': num(getattr(symbol, 'volume_max', 0)),
        'bid': bid,
        'ask': ask,
        'last': last,
        'change': change,
        'changePct': ((change / open_price) * 100) if open_price else 0,
        'spread': num(symbol.spread),
        'sessionOpen': open_price,
        'tradeMode': int(symbol.trade_mode or 0),
        'contractSize': num(getattr(symbol, 'trade_contract_size', 0)),
        'tickValue': num(getattr(symbol, 'trade_tick_value', 0)),
    }


def status_payload():
    ensure()
    terminal = mt5.terminal_info() or type('TerminalInfo', (), {})()
    account = mt5.account_info()
    symbols = mt5.symbols_get() or []
    synt = [s for s in symbols if is_synt(s)]
    connected = bool(getattr(terminal, 'connected', False))
    return {
        'ok': True,
        'terminal': {
            'name': getattr(terminal, 'name', None) or 'MetaTrader 5',
            'build': int(getattr(terminal, 'build', 0) or 0),
            'connected': connected,
            'server': str(getattr(terminal, 'server', None) or ''),
            'dataPath': str(getattr(terminal, 'data_path', None) or ''),
        },
        'account': {
            'login': int(account.login) if account else None,
            'server': str(account.server or '') if account else '',
            'tradeMode': int(account.trade_mode) if account else None,
            'leverage': int(account.leverage) if account else None,
            'balance': num(account.balance) if account else 0,
            'currency': str(account.currency or '') if account else '',
        } if account else None,
        'symbolCount': len(symbols),
        'syntCount': len({s.name for s in synt}),
        'reason': 'ready' if connected and synt else 'no-syntx',
    }


def symbols_payload():
    ensure()
    mt5.symbols_get()
    out = []
    for symbol in mt5.symbols_get() or []:
        if not is_synt(symbol):
            continue
        try:
            mt5.symbol_select(symbol.name, True)
        except Exception:
            pass
        info = mt5.symbol_info(symbol.name)
        if info is not None:
            out.append(symbol_payload(info))
    out.sort(key=lambda row: (row['family'], row['symbol']))
    return {'ok': True, 'symbols': out}


def quote_payload(symbol):
    ensure()
    mt5.symbol_select(symbol, True)
    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None and info is not None:
        tick = type('Tick', (), {
            'bid': info.bid, 'ask': info.ask, 'last': info.last or (info.bid + info.ask) / 2,
            'time': int(time.time()), 'volume': 0,
        })()
    if tick is None:
        raise RuntimeError(f'MT5 returned no quote for {symbol}')
    bid, ask = num(tick.bid), num(tick.ask)
    last = num(tick.last) or ((bid + ask) / 2 if bid and ask else bid)
    open_price = num(getattr(info, 'session_open', 0)) if info is not None else 0
    change = last - open_price if open_price else 0
    return {
        'ok': True,
        'symbol': symbol,
        'bid': bid,
        'ask': ask,
        'last': last,
        'time': int(getattr(tick, 'time', 0) or time.time()),
        'volume': num(getattr(tick, 'volume', 0)),
        'spread': num(getattr(tick, 'spread', 0)),
        'change': change,
        'changePct': (change / open_price) * 100 if open_price else 0,
        'sessionOpen': open_price,
    }


def candles_payload(symbol, timeframe, limit):
    ensure()
    tf = MT5_TF.get(timeframe)
    if tf is None:
        raise RuntimeError(f'SyntX does not support {timeframe} candles here; use 1m or higher')
    limit = max(10, min(int(limit or 600), 5000))
    mt5.symbol_select(symbol, True)
    now = time.time()
    ratio = SECONDS.get(timeframe, 60)
    since = now - limit * ratio - 120
    rows = mt5.copy_rates_range(
        symbol, tf,
        dt.datetime.fromtimestamp(since, tz=UTC),
        dt.datetime.fromtimestamp(now, tz=UTC),
    )
    if rows is None or len(rows) == 0:
        rows = mt5.copy_rates_from_pos(symbol, tf, 0, limit)
    if rows is None or len(rows) == 0:
        raise RuntimeError(f'MT5 returned no history for {symbol} {timeframe}')
    candles = []
    for row in rows:
        try:
            candles.append({
                'time': int(row[0]),
                'open': num(row[1]),
                'high': num(row[2]),
                'low': num(row[3]),
                'close': num(row[4]),
                'volume': num(row[5]),
            })
        except (TypeError, ValueError, IndexError):
            continue
    candles = [c for c in candles if c['close'] > 0 and c['high'] >= c['low']]
    if not candles:
        raise RuntimeError(f'MT5 history for {symbol} {timeframe} was empty')
    return {'ok': True, 'symbol': symbol, 'timeframe': timeframe, 'candles': candles[-limit:]}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError:
            continue
        request_id = request.get('id')
        command = request.get('cmd')
        params = request.get('params') or {}
        try:
            if command == 'status':
                send({'id': request_id, 'ok': True, 'data': status_payload()})
            elif command == 'symbols':
                send({'id': request_id, 'ok': True, 'data': symbols_payload()})
            elif command == 'quote':
                send({'id': request_id, 'ok': True, 'data': quote_payload(str(params.get('symbol', '')))})
            elif command == 'candles':
                send({
                    'id': request_id, 'ok': True,
                    'data': candles_payload(
                        str(params.get('symbol', '')),
                        str(params.get('timeframe', '1m')),
                        int(params.get('limit') or 600),
                    ),
                })
            else:
                raise RuntimeError(f'Unknown bridge command: {command}')
        except Exception as exc:
            send({'id': request_id, 'ok': False, 'error': str(exc)})


if __name__ == '__main__':
    main()