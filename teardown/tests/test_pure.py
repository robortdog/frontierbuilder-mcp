from teardown_mcp.analyze import _beats, dedupe_lines
from teardown_mcp.media import pick_timestamps
from teardown_mcp.transcribe import speech_units


def test_speech_units_mixed():
    assert speech_units("一个 MCP 还没干活, 吃掉 244 万 token") == (9, 3)
    assert speech_units("Follow for part two, it's free") == (0, 6)


def test_pick_timestamps_caps_and_includes_cuts():
    ts = pick_timestamps(20.0, [5.1], every_seconds=2, max_frames=40)
    assert ts[0] == 0.0 and 5.3 in ts and ts == sorted(ts)
    capped = pick_timestamps(60.0, [], every_seconds=1, max_frames=5)
    assert len(capped) == 5 and capped[0] == 0.0


def test_dedupe_lines_drops_fragments_and_punct_variants():
    lines = ["一个MCP·还没干活", "一个MCP，还没干活，", "就先吃掉244万", "token。", "FIELD TEST", "#003",
             "FIELD TEST #003", "x"]
    out = dedupe_lines(lines)
    assert "FIELD TEST #003" in out and "FIELD TEST" not in out and "#003" not in out
    assert sum("还没干活" in x for x in out) == 1
    assert "x" not in out


def test_beats_split_on_cut_after_target():
    segs = [{"start": i * 2.0, "end": i * 2.0 + 1.8, "text": f"s{i}"} for i in range(10)]
    beats = _beats(segs, cuts=[7.9], duration=20.0)
    assert beats[0]["start"] == 0.0 and beats[-1]["end"] == 20.0
    assert beats[1]["start"] == 8.0  # split at the cut once >= 6 s elapsed
    assert all(b["end"] - b["start"] <= 12.0 + 2 for b in beats)
