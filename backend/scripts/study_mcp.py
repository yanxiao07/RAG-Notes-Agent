"""可选的本地 stdio 服务，完全不加载应用配置或数据库。
SDK 示例 https://pypi.org/project/mcp/1.30.0/
"""

from typing import Annotated

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from pydantic import Field

from app.agent.review_plan import review_plan as make_plan

server = FastMCP("RAG Notes Study")


@server.tool(annotations=ToolAnnotations(readOnlyHint=True, openWorldHint=False))
def review_plan(
    days: Annotated[int, Field(ge=1, le=30)], minutes: Annotated[int, Field(ge=10, le=240)]
) -> dict[str, object]:
    """按天数和每日分钟数生成包含回顾、练习、纠错的复习计划。"""
    return make_plan(days, minutes)


if __name__ == "__main__":
    server.run(transport="stdio")
