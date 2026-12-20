"""End-to-end MCP check: spawn the stdio server, list tools, call each tool.

Usage: python scripts/smoke_client.py <video>
"""
import asyncio
import json
import sys
import time
from pathlib import Path

from mcp.client.session import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client

ROOT = Path(__file__).resolve().parents[1]


async def main(video: str) -> None:
    params = StdioServerParameters(command=sys.executable, args=["-m", "teardown_mcp.server"],
                                   cwd=str(ROOT), env={"HF_HUB_DISABLE_SYMLINKS_WARNING": "1"})
    async with stdio_client(params) as (r, w), ClientSession(r, w) as s:
        await s.initialize()
        tools = await s.list_tools()
        print("tools:", [t.name for t in tools.tools])
        for name, args in [
            ("keyframes", {"path": video, "every_seconds": 4, "max_frames": 6}),
            ("transcribe_video", {"path": video, "vocabulary": "Claude Code, MCP, token"}),
            ("teardown", {"path": video, "vocabulary": "Claude Code, MCP, token"}),
        ]:
            t = time.perf_counter()
            res = await s.call_tool(name, args, read_timeout_seconds=900)
            kinds = [c.type for c in res.content]
            imgs = [c for c in res.content if c.type == "image"]
            first = res.content[0].text if res.content and res.content[0].type == "text" else ""
            print(f"{name}: {time.perf_counter() - t:.1f}s isError={res.is_error} "
                  f"blocks={len(kinds)} images={len(imgs)} "
                  f"img_kb={[len(i.data) * 3 // 4 // 1024 for i in imgs][:6]}")
            if res.is_error:
                print(first)
            elif name == "teardown":
                d = json.loads(first)
                print("  hook:", d["hook"]["spoken"], "| cuts/10s:", d["pacing"]["cuts_per_10s"],
                      "| wpm:", d["pacing"]["words_per_minute"])


asyncio.run(main(sys.argv[1]))
