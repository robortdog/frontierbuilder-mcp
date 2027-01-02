The official Hugging Face MCP server is reasonably safe to connect to if you limit what it can do. I couldn't find a complete list of tool names. The docs and README describe categories, and the sources disagree on the tool count (7 to 8, plus a 53-function "PTC" profile).

**Safety**
- It's run by Hugging Face. The hosted endpoint is `https://huggingface.co/mcp`, and the source is open at `huggingface/hf-mcp-server`.
- Without authentication you only get read-only discovery tools. Write, repo-creation, Jobs and Sandbox tools need a token and work within that token's scopes.
- You can turn tools on or off at huggingface.co/settings/mcp. If you self-host, `DISABLE_TOOLS` hides tools and rejects calls to them.
- The main risk is community Spaces. "Dynamic Spaces" and any Gradio Spaces you add let the assistant call third-party code, and that code isn't vetted by Hugging Face. Results from those tools could also carry prompt injection. Only add Spaces you trust, and turn off dynamic Spaces if you don't need them (`?gradio=none`).
- Jobs run on Hugging Face infrastructure, so they can use compute you pay for.
- If you self-host, note that the metrics password doesn't protect `/mcp`, and logs can contain sensitive data.

**Tools by category**

| Category | Writes? |
|---|---|
| Hub filesystem (`hf_fs`), repo search, repo details, docs search, papers | Read-only |
| Repo contribution ("Contribute Repos") | **Yes.** It creates repos and writes files. |
| Jobs (`hf_jobs`, plus `hf_jobs_list`, `hf_job_get` and `hf_job_logs` for reading) | **Yes** for running and scheduling jobs. The list, get and logs tools only read. |
| Sandboxes | Probably. It creates sandboxes and manages files in them, though the docs don't give details. |
| Dynamic Space and Gradio Spaces | Depends on the Space |

**Delete:** I found no documented delete tool. The PTC profile's "repository writes" aren't itemized, so I can't rule out deletion there. Check the tool list your client shows after connecting.

**To stay safe**
1. Use a fine-grained, read-only token, or connect anonymously.
2. Leave Contribute Repos, Jobs and Sandboxes off unless you need them.
3. Keep client-side approval prompts on for any write tool.

Sources:
- [Hugging Face MCP Server docs](https://huggingface.co/docs/hub/en/agents-mcp)
- [hf-mcp-server README](https://raw.githubusercontent.com/huggingface/hf-mcp-server/main/README.md)
- [hf-mcp-server on GitHub](https://github.com/huggingface/hf-mcp-server)