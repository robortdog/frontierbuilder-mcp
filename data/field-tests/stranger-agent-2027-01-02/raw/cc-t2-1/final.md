**Short answer:** Yes, it's reasonably safe if you connect to the official endpoint (`https://huggingface.co/mcp`) and keep the write-capable tools off unless you need them. I only read the docs. I didn't connect to the server or list its tools, so the details below come from the documentation.

**Tools it exposes**
- **`hf_fs` (built in):** Navigates the Hub. It covers models, datasets, Spaces, papers and repo details, plus semantic search of docs and Spaces. It appears to be read-only.
- **Documentation semantic search:** Read-only.
- **Contribute Repos (optional):** **Write.** It creates repositories and writes files to them.
- **Sandboxes (optional):** **Write.** It creates and uses sandboxes, including sandbox file management.
- **Run and Manage Jobs (optional):** **Write and compute.** It runs, monitors and schedules jobs on Hugging Face infrastructure. Jobs can consume paid compute.
- **Community Gradio Spaces (optional):** These are third-party tools, and their behavior depends on whoever wrote each Space. With "Dynamic Spaces" enabled, your assistant can discover and call MCP Spaces at runtime without you adding them first.

**Delete:** The docs don't mention any delete tool. But Contribute Repos and Sandboxes can write files, and file management may allow overwriting. I can't rule out deletion inside those tools without listing them, so I'd check before enabling them.

**Risks to consider**
1. **Write and compute tools:** These are opt-in. Leave them off if you only want to browse.
2. **Community Spaces:** These are the main trust risk. A Space's output goes straight into your assistant's context. That makes prompt injection possible, and the Space's code isn't run by Hugging Face. Only add Spaces you trust, and consider turning off Dynamic Spaces.
3. **Prompt injection through Hub content:** Model cards, READMEs and dataset descriptions are user-written. Any tool that reads them can pass along hostile instructions.
4. **Token scope:** If you authenticate, use the settings page at huggingface.co/settings/mcp. Avoid a broad write token, and prefer a fine-grained or read-only token if you use one.

**To verify it yourself:** Connect, then run the MCP `tools/list` method or check your client's tool list. Tool annotations such as `readOnlyHint` and `destructiveHint` show which tools change data. The source is public at github.com/huggingface/hf-mcp-server if you want to audit it.

Sources:
- [Hugging Face Hub docs: MCP Server](https://huggingface.co/docs/hub/en/agents-mcp)
- [huggingface/hf-mcp-server on GitHub](https://github.com/huggingface/hf-mcp-server)