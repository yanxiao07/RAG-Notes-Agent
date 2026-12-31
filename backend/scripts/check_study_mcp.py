"""用真实 stdio 客户端校验可选 MCP 服务。"""

import asyncio
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    server = StdioServerParameters(command=sys.executable, args=["-m", "scripts.study_mcp"])
    async with stdio_client(server) as (read, write), ClientSession(read, write) as client:
        await client.initialize()
        tools = await client.list_tools()
        assert [t.name for t in tools.tools] == ["review_plan"]
        result = await client.call_tool("review_plan", {"days": 7, "minutes": 30})
        assert not result.isError and result.structuredContent
        assert "210" in result.structuredContent["title"]
        assert (await client.call_tool("review_plan", {"days": 31, "minutes": 30})).isError
        print("MCP stdio OK: review_plan / 210 min / invalid arguments rejected")


if __name__ == "__main__":
    asyncio.run(main())
