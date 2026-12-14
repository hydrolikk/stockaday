import httpx
import pytest

from jobs import config
from jobs.net import RateLimiter, SecClient, get_with_retry


def _client(statuses: list[int], seen: list[httpx.Request]) -> httpx.Client:
    it = iter(statuses)

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(next(it), json={"ok": True})

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_retries_then_succeeds() -> None:
    waits: list[float] = []
    seen: list[httpx.Request] = []
    resp = get_with_retry(_client([503, 429, 200], seen), "https://x.test/a", sleep=waits.append)
    assert resp.status_code == 200 and len(seen) == 3
    # increasing waits (2s then 8s, each with up to 25% jitter)
    assert 2.0 <= waits[0] <= 2.5 and 8.0 <= waits[1] <= 10.0


def test_gives_up_after_all_waits() -> None:
    seen: list[httpx.Request] = []
    with pytest.raises(httpx.HTTPStatusError):
        get_with_retry(_client([500] * 4, seen), "https://x.test/a", sleep=lambda s: None)
    assert len(seen) == 4


def test_does_not_retry_client_errors() -> None:
    seen: list[httpx.Request] = []
    with pytest.raises(httpx.HTTPStatusError):
        get_with_retry(_client([404, 200], seen), "https://x.test/a", sleep=lambda s: None)
    assert len(seen) == 1


def test_rate_limiter_spaces_calls() -> None:
    now = [0.0]
    limiter = RateLimiter(5, clock=lambda: now[0], sleep=lambda s: now.__setitem__(0, now[0] + s))
    for _ in range(11):
        limiter.wait()
    assert now[0] == pytest.approx(2.0)  # 11 calls at 5/s span 2 seconds


def test_sec_client_sends_user_agent_and_is_rate_limited() -> None:
    seen: list[httpx.Request] = []
    calls: list[int] = []

    class CountingLimiter(RateLimiter):
        def wait(self) -> None:
            calls.append(1)

    client = SecClient(
        user_agent="TestApp contact@example.com", limiter=CountingLimiter(5), client=None
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={})

    client.client = httpx.Client(
        headers=client.client.headers, transport=httpx.MockTransport(handler)
    )
    client.get_json("https://www.sec.gov/files/x.json")
    assert seen[0].headers["User-Agent"] == "TestApp contact@example.com"
    assert calls == [1]


def test_sec_user_agent_must_have_contact(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SEC_USER_AGENT", "NoContact")
    with pytest.raises(config.ConfigError, match="contact email"):
        config.sec_user_agent()
    monkeypatch.setenv("SEC_USER_AGENT", "")
    with pytest.raises(config.ConfigError, match="not set"):
        config.sec_user_agent()
