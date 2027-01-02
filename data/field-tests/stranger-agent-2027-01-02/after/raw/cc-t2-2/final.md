**Short answer:** It's the official Hugging Face server, and it's reasonably safe if you keep the default read-only setup. The optional tools can write, and I found nothing that deletes. I haven't audited the code, and I couldn't get an authoritative per-tool list.

## What it exposes

**Default (read-only):**
- `hf_fs` is the main built-in tool. It browses the Hub (models, datasets, Spaces, papers) and runs semantic search over the docs and Spaces.
- Documentation search and paper search also exist, per the docs' example prompts.

**Optional, enabled in your [MCP settings](https://huggingface.co/settings/mcp):**

| Tool | Write capability |
|---|---|
| Contribute Repos | **Yes.** It creates repos and writes files to the repos it created. |
| Sandboxes | **Yes.** It creates sandboxes and manages the files in them. |
| Run and Manage Jobs | **Yes.** It runs, monitors and schedules jobs on HF infrastructure. These run under your account and can use compute you pay for. |
| Community Spaces (Gradio MCP apps) | **Depends on the Space.** Each Space defines its own tools, and third-party code processes whatever you send it. |
| Dynamic Spaces | **Depends on the Space.** The assistant can discover and call MCP Spaces at runtime without you adding them. |

## Delete operations

The docs I read don't list any delete tool. The write tools are described as create, write and run. I couldn't confirm the exact tool schemas, so check what your client actually lists after connecting. The README also mentions a `DISABLE_TOOLS` option for hiding and blocking specific tools when you run the server locally.

## Safety notes

- **Keep the optional tools off** unless you need them, especially Jobs and Spaces, to limit what the assistant can do.
- **Keep tool-call approval on** in your client for anything that writes or runs jobs.
- **Use a fine-grained, least-privilege HF token** if you authenticate. Avoid a full-access write token.
- **Treat Space outputs as untrusted.** Community tools and content from the Hub could carry prompt injection.
- **Be careful with dynamic Spaces,** since they let the model call tools you haven't reviewed.
- **Running it locally** via npx or Docker gives you more control, including `DISABLE_TOOLS`.
- **No independent audit found.** Glama lists the security status as "not tested". That is a lack of assessment, not a finding of problems.

To get the exact tool list, read the [README](https://github.com/huggingface/hf-mcp-server) or run the client's tool listing after connecting. I can fetch the README and pull out the tool definitions if you'd like.

Sources:
- [Hugging Face MCP Server docs](https://huggingface.co/docs/hub/en/hf-mcp-server)
- [huggingface/hf-mcp-server (GitHub)](https://github.com/huggingface/hf-mcp-server)
- [Hub docs: agents-mcp](https://huggingface.co/docs/hub/en/agents-mcp)
- [Glama listing](https://glama.ai/mcp/servers/y5axm1cr4y)