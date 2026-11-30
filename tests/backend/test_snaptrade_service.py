"""Purpose: Unit-test the SnapTrade brokerage integration with a fake SnapTrade client and a fake exchange-rate feed."""

import datetime as dt
import json
from types import SimpleNamespace

import pytest

import snaptrade_service as st

USD_RATE = 1.4


class _Resp:
    """Mimics an SDK response object, which exposes its payload on `.body`."""

    def __init__(self, payload):
        self.body = payload


class _FakeAccounts:
    """Stands in for client.account_information with canned accounts, positions and history."""

    def __init__(self, accounts, positions=None, history=None, position_errors=(), history_errors=()):
        self._accounts = accounts
        self._positions = positions or {}
        self._history = history or {}
        self._position_errors = set(position_errors)
        self._history_errors = set(history_errors)
        self.position_calls = []

    def list_user_accounts(self, timeout):
        return _Resp(self._accounts)

    def get_all_account_positions(self, account_id, timeout):
        self.position_calls.append(account_id)
        if account_id in self._position_errors:
            raise RuntimeError("positions down")
        return _Resp({"results": self._positions.get(account_id, [])})

    def get_account_balance_history(self, account_id, timeout):
        if account_id in self._history_errors:
            raise RuntimeError("history down")
        return _Resp(self._history.get(account_id, {}))


def _client(**kwargs):
    return SimpleNamespace(account_information=_FakeAccounts(**kwargs))


def _account(id_="a1", name="TFSA", amount=1000.0, currency="CAD", **extra):
    return {"id": id_, "name": name, "balance": {"total": {"amount": amount, "currency": currency}}, **extra}


def _position(symbol, units, price, currency="CAD", **instrument):
    return {"units": units, "price": price, "currency": currency, "instrument": {"symbol": symbol, **instrument}}


@pytest.fixture(autouse=True)
def _fixed_fx(monkeypatch):
    """CAD is 1.0, USD is a fixed 1.4, anything else is unsupported, and nothing hits the network."""

    def rate(currency):
        currency = currency.upper()
        if currency == "CAD":
            return 1.0
        if currency == "USD":
            return USD_RATE
        raise st.SnapTradeUnavailable(f"Unsupported balance currency: {currency}")

    monkeypatch.setattr(st, "cad_rate", rate)


def _use(monkeypatch, client):
    monkeypatch.setattr(st, "build_client", lambda: client)
    return client


# ---------- build_client ----------

def test_build_client_requires_credentials(monkeypatch) -> None:
    monkeypatch.delenv("SNAPTRADE_CLIENT_ID", raising=False)
    monkeypatch.delenv("SNAPTRADE_CONSUMER_KEY", raising=False)

    with pytest.raises(st.SnapTradeUnavailable, match="credentials are not configured"):
        st.build_client()


def test_build_client_requires_both_keys(monkeypatch) -> None:
    monkeypatch.setenv("SNAPTRADE_CLIENT_ID", "id")
    monkeypatch.delenv("SNAPTRADE_CONSUMER_KEY", raising=False)

    with pytest.raises(st.SnapTradeUnavailable, match="credentials"):
        st.build_client()


def test_build_client_reports_missing_sdk(monkeypatch) -> None:
    monkeypatch.setenv("SNAPTRADE_CLIENT_ID", "id")
    monkeypatch.setenv("SNAPTRADE_CONSUMER_KEY", "key")
    monkeypatch.setattr(st, "SnapTrade", None)

    with pytest.raises(st.SnapTradeUnavailable, match="SDK is not installed"):
        st.build_client()


def test_build_client_passes_credentials_to_the_sdk(monkeypatch) -> None:
    monkeypatch.setenv("SNAPTRADE_CLIENT_ID", "client-123")
    monkeypatch.setenv("SNAPTRADE_CONSUMER_KEY", "secret-456")
    seen = {}

    class _Auth:
        @staticmethod
        def personal_api_key(client_id, consumer_key):
            seen["auth"] = (client_id, consumer_key)
            return "auth-token"

    monkeypatch.setattr(st, "SnapTradeAuth", _Auth)
    monkeypatch.setattr(st, "SnapTrade", lambda auth: {"auth": auth})

    assert st.build_client() == {"auth": "auth-token"}
    assert seen["auth"] == ("client-123", "secret-456")


# ---------- body ----------

def test_body_unwraps_sdk_responses_and_passes_plain_values_through() -> None:
    assert st.body(_Resp({"a": 1})) == {"a": 1}
    assert st.body([1, 2]) == [1, 2]


# ---------- cad_rate (real implementation, fake network) ----------

class _FxResponse:
    def __init__(self, payload):
        self._payload = payload

    def read(self):
        return json.dumps(self._payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture
def real_cad_rate(monkeypatch):
    """Undo the autouse stub so these tests exercise the real cad_rate, with an empty cache."""
    monkeypatch.undo()
    monkeypatch.setattr(st, "_fx_cache", {})
    calls = []

    def fake_urlopen(request, timeout):
        calls.append(request.full_url)
        return _FxResponse({"observations": [{"FXUSDCAD": {"v": "1.3500"}}, {"FXUSDCAD": {"v": "1.3725"}}]})

    monkeypatch.setattr(st, "urlopen", fake_urlopen)
    return calls


def test_cad_rate_is_one_for_cad_without_any_network_call(real_cad_rate) -> None:
    assert st.cad_rate("CAD") == 1.0
    assert st.cad_rate("cad") == 1.0
    assert real_cad_rate == []


def test_cad_rate_rejects_unsupported_currencies(real_cad_rate) -> None:
    with pytest.raises(st.SnapTradeUnavailable, match="EUR"):
        st.cad_rate("EUR")


def test_cad_rate_uses_the_latest_bank_of_canada_observation(real_cad_rate) -> None:
    assert st.cad_rate("USD") == pytest.approx(1.3725)
    assert "bankofcanada.ca" in real_cad_rate[0]


def test_cad_rate_caches_usd_for_an_hour(real_cad_rate) -> None:
    st.cad_rate("USD")
    st.cad_rate("usd")

    assert len(real_cad_rate) == 1


def test_cad_rate_refetches_after_the_cache_expires(real_cad_rate, monkeypatch) -> None:
    st._fx_cache["USD"] = (1.0, 0.0)

    assert st.cad_rate("USD") == pytest.approx(1.3725)
    assert len(real_cad_rate) == 1


# ---------- get_account_value_cad ----------

def test_account_value_converts_usd_and_counts_by_currency(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts=[_account("a", amount=1000, currency="CAD"), _account("b", amount=500, currency="USD")]))

    result = st.get_account_value_cad()

    assert result["accountValueCad"] == pytest.approx(1000 + 500 * USD_RATE)
    assert (result["accountCount"], result["cadAccountCount"], result["usdAccountCount"]) == (2, 1, 1)
    assert result["unknownAccountCount"] == 0


@pytest.mark.parametrize("wrapper", [lambda a: {"data": a}, lambda a: {"accounts": a}, lambda a: a])
def test_account_value_accepts_every_payload_shape(monkeypatch, wrapper) -> None:
    _use(monkeypatch, _client(accounts=wrapper([_account(amount=250)])))

    assert st.get_account_value_cad()["accountValueCad"] == 250


def test_account_value_counts_accounts_without_a_balance_as_unknown(monkeypatch) -> None:
    accounts = [{"id": "x"}, {"id": "y", "balance": {"total": None}}, _account(amount="not a number")]
    _use(monkeypatch, _client(accounts=accounts))

    result = st.get_account_value_cad()

    assert result["unknownAccountCount"] == 3
    assert result["accountValueCad"] == 0


def test_account_value_treats_unsupported_currencies_as_unknown(monkeypatch) -> None:
    """One EUR account should be counted as unknown, not fail the whole request."""
    _use(monkeypatch, _client(accounts=[_account("a", amount=100), _account("b", amount=50, currency="EUR")]))

    result = st.get_account_value_cad()

    assert result["accountValueCad"] == 100
    assert result["unknownAccountCount"] == 1


def test_account_value_handles_an_unexpected_payload(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts={"data": "oops"}))

    assert st.get_account_value_cad()["accountCount"] == 0


def test_account_value_rounds_to_cents(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts=[_account(amount=10.004), _account("b", amount=0.001)]))

    assert st.get_account_value_cad()["accountValueCad"] == 10.0


# ---------- normalize_account_category ----------

@pytest.mark.parametrize(
    "account, expected",
    [
        ({"account_category": "TFSA"}, "TFSA"),
        ({"raw_type": "rrsp"}, "RRSP"),
        ({"name": "My FHSA"}, "FHSA"),
        ({"name": "RRSP Investment"}, "RRSP"),
        ({"name": "Personal"}, "PERSONAL"),
        ({"raw_type": "Taxable"}, "PERSONAL"),
        ({"name": "Non-registered", "raw_type": "NONREGISTERED"}, "PERSONAL"),
        ({"name": "Investment account"}, "PERSONAL"),
        ({"name": "Chequing"}, "CHECKING"),
        ({"raw_type": "CHECKING"}, "CHECKING"),
        ({"name": "Savings"}, "SAVINGS"),
        ({"raw_type": "SAVINGS"}, "SAVINGS"),
        ({"name": "Cash"}, "CASH"),
        ({"raw_type": "DEPOSIT"}, "CASH"),
        ({"name": "Crypto wallet"}, "UNKNOWN"),
        ({}, "UNKNOWN"),
    ],
)
def test_normalize_account_category(account, expected) -> None:
    assert st.normalize_account_category(account) == expected


# ---------- get_snaptrade_portfolio ----------

def test_portfolio_maps_accounts_and_positions(monkeypatch) -> None:
    accounts = [_account("tfsa-1", name="TFSA", amount=2000), _account("rrsp-1", name="RRSP", amount=100, currency="USD")]
    positions = {
        "tfsa-1": [
            _position("aapl", 2, 150, currency="USD", description="Apple Inc.", kind="equity"),
            _position("XEQT", 10, 30),
        ],
    }
    client = _use(monkeypatch, _client(accounts=accounts, positions=positions))

    result = st.get_snaptrade_portfolio()

    assert result["source"] == "live"
    assert result["accountCount"] == 2
    assert result["accountValueCad"] == pytest.approx(2000 + 100 * USD_RATE)
    assert [a["type"] for a in result["accounts"]] == ["TFSA", "RRSP"]
    apple, xeqt = result["holdings"]
    assert apple == {
        "id": "account-1-holding-1",
        "accountId": "account-1",
        "accountType": "TFSA",
        "symbol": "AAPL",
        "name": "Apple Inc.",
        "quantity": 2.0,
        "price": 150.0,
        "value": pytest.approx(2 * 150 * USD_RATE),
        "currency": "USD",
        "platform": "Wealthsimple",
        "kind": "equity",
    }
    assert xeqt["name"] == "XEQT" and xeqt["kind"] == "asset" and xeqt["value"] == 300
    assert client.account_information.position_calls == ["tfsa-1", "rrsp-1"]


def test_portfolio_never_exposes_real_account_ids(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts=[_account("secret-broker-id")], positions={"secret-broker-id": [_position("VFV", 1, 100)]}))

    result = st.get_snaptrade_portfolio()

    assert "secret-broker-id" not in json.dumps(result)


@pytest.mark.parametrize("name, symbol", [("Cash", "CASH"), ("MSB Cash", "MSB"), ("Checking", "CHECKING")])
def test_portfolio_turns_a_funded_cash_account_into_a_cash_holding(monkeypatch, name, symbol) -> None:
    _use(monkeypatch, _client(accounts=[_account("c1", name=name, amount=750)]))

    holding = st.get_snaptrade_portfolio()["holdings"][0]

    assert (holding["symbol"], holding["value"], holding["kind"]) == (symbol, 750, "cash")


def test_portfolio_skips_empty_cash_accounts(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts=[_account("c1", name="Cash", amount=0)]))

    assert st.get_snaptrade_portfolio()["holdings"] == []


@pytest.mark.parametrize(
    "name, raw_type, expected_type",
    [
        ("Everyday Chequing", "CHECKING", "CHECKING"),
        ("High Interest Savings", "SAVINGS", "SAVINGS"),
    ],
)
def test_portfolio_keeps_cash_account_types_distinct(monkeypatch, name, raw_type, expected_type) -> None:
    _use(monkeypatch, _client(accounts=[_account("c1", name=name, raw_type=raw_type, amount=750)]))

    result = st.get_snaptrade_portfolio()

    assert result["accounts"][0]["type"] == expected_type
    assert result["holdings"][0]["accountType"] == expected_type


def test_portfolio_disambiguates_repeated_account_names(monkeypatch) -> None:
    accounts = [
        _account("c1", name="Wealthsimple", raw_type="CASH"),
        _account("c2", name="Wealthsimple", raw_type="CASH"),
    ]
    _use(monkeypatch, _client(accounts=accounts))

    names = [account["name"] for account in st.get_snaptrade_portfolio()["accounts"]]

    assert names == ["Cash — Wealthsimple (cash 1)", "Cash — Wealthsimple (cash 2)"]


def test_portfolio_keeps_the_account_when_positions_fail(monkeypatch) -> None:
    _use(monkeypatch, _client(accounts=[_account("a1")], position_errors=["a1"]))

    result = st.get_snaptrade_portfolio()

    assert result["accountCount"] == 1
    assert result["holdings"] == []


def test_portfolio_skips_positions_without_an_instrument_or_symbol(monkeypatch) -> None:
    positions = {"a1": [{"units": 1, "price": 1}, {"instrument": {"symbol": ""}}, _position("", 1, 1, raw_symbol="shop"), "junk"]}
    _use(monkeypatch, _client(accounts=[_account("a1")], positions=positions))

    assert [h["symbol"] for h in st.get_snaptrade_portfolio()["holdings"]] == ["SHOP"]


def test_portfolio_does_not_request_positions_for_accounts_without_an_id(monkeypatch) -> None:
    client = _use(monkeypatch, _client(accounts=[_account(id_="")]))

    st.get_snaptrade_portfolio()

    assert client.account_information.position_calls == []


def test_portfolio_values_unsupported_currencies_at_zero(monkeypatch) -> None:
    positions = {"a1": [_position("SAP", 1, 100, currency="EUR")]}
    _use(monkeypatch, _client(accounts=[_account("a1", amount=500, currency="EUR")], positions=positions))

    result = st.get_snaptrade_portfolio()

    assert result["accountValueCad"] == 0
    assert result["holdings"][0]["value"] == 0


def test_portfolio_names_accounts_from_the_institution_when_needed(monkeypatch) -> None:
    accounts = [{"id": "a", "institution_name": "Wealthsimple"}, {"id": "b"}]
    _use(monkeypatch, _client(accounts=accounts))

    assert [a["name"] for a in st.get_snaptrade_portfolio()["accounts"]] == ["Wealthsimple", "Unknown account"]


# ---------- get_snaptrade_history ----------

def _day(days_ago: int) -> str:
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days_ago)).strftime("%Y-%m-%d")


def test_history_adds_accounts_together_by_date(monkeypatch) -> None:
    history = {
        "a": {"currency": "CAD", "history": [{"date": _day(5), "total_value": 100}, {"date": _day(3), "total_value": 110}]},
        "b": {"currency": "USD", "history": [{"date": _day(5), "total_value": {"amount": 10, "currency": "USD"}}]},
    }
    _use(monkeypatch, _client(accounts=[{"id": "a"}, {"id": "b"}], history=history))

    points = st.get_snaptrade_history(30)["points"]

    assert [p["value"] for p in points] == [pytest.approx(100 + 10 * USD_RATE), 110]
    assert points[0]["time"] < points[1]["time"]


def test_history_drops_points_older_than_the_window(monkeypatch) -> None:
    history = {"a": {"history": [{"date": _day(400), "total_value": 1}, {"date": _day(2), "total_value": 2}]}}
    _use(monkeypatch, _client(accounts=[{"id": "a"}], history=history))

    assert [p["value"] for p in st.get_snaptrade_history(30)["points"]] == [2]


def test_history_skips_bad_accounts_and_bad_points(monkeypatch) -> None:
    history = {"ok": {"history": [{"date": "not-a-date", "total_value": 5}, "junk", {"date": _day(1), "total_value": 7}]}}
    _use(monkeypatch, _client(accounts=[{"id": ""}, {"id": "broken"}, {"id": "ok"}], history=history, history_errors=["broken"]))

    result = st.get_snaptrade_history(30)

    assert result["success"] is True and result["source"] == "live"
    assert [p["value"] for p in result["points"]] == [7]


def test_history_values_unsupported_currencies_at_zero(monkeypatch) -> None:
    history = {"a": {"currency": "EUR", "history": [{"date": _day(1), "total_value": 99}]}}
    _use(monkeypatch, _client(accounts=[{"id": "a"}], history=history))

    assert st.get_snaptrade_history(30)["points"][0]["value"] == 0


def test_history_treats_a_zero_day_window_as_one_day(monkeypatch) -> None:
    history = {"a": {"history": [{"date": _day(0), "total_value": 1}, {"date": _day(3), "total_value": 2}]}}
    _use(monkeypatch, _client(accounts=[{"id": "a"}], history=history))

    assert [p["value"] for p in st.get_snaptrade_history(0)["points"]] == [1]
