# Screencast2 MCP Server

MCP (Model Context Protocol) server that exposes Screencast2 screenshot upload functionality to Claude Code.

## Installation

```bash
cd mcp-server
bun install
```

## Configuration

Add to `~/.mcp.json`:

```json
{
  "mcpServers": {
    "screencast2": {
      "command": "/home/valentin/.bun/bin/bun",
      "args": ["run", "/home/valentin/projects/screencast2/mcp-server/src/index.ts"],
      "env": {
        "SC2_UPLOAD_SECRET": "your-upload-secret-here"
      }
    }
  }
}
```

Get the upload secret from:
- Screencast2 desktop app: Settings > API Key section
- Or from Cloudflare Pages environment variables

## Available Tools

### upload_screenshot

Upload an image file to Cloudflare R2 and get a public URL.

```
Parameters:
- file_path (required): Absolute path to the image file
- custom_id (optional): Custom ID for the URL

Returns: URL and ID of uploaded screenshot
```

### upload_screenshot_base64

Upload an image from base64-encoded data.

```
Parameters:
- base64_data (required): Base64-encoded image data (PNG format assumed)
- custom_id (optional): Custom ID for the URL

Returns: URL and ID of uploaded screenshot
```

### list_screenshots

List all screenshots stored in Cloudflare R2.

```
Parameters: None

Returns: List of screenshots with IDs, dates, sizes, and URLs
```

### delete_screenshot

Delete a screenshot from Cloudflare R2.

```
Parameters:
- id (required): Screenshot ID to delete (e.g., "abc12345" or "abc12345.png")

Returns: Success confirmation
```

### get_screenshot_url

Get the public URL for a screenshot ID.

```
Parameters:
- id (required): Screenshot ID

Returns: Public URL for the screenshot
```

## Usage in Claude Code

Once configured, you can use the tools directly:

```
Claude, upload the screenshot at /home/valentin/screenshots/example.png
```

```
Claude, list all my screenshots
```

```
Claude, delete screenshot abc12345
```

## Environment Variables

- `SC2_UPLOAD_SECRET` (required): Authentication token for uploads
- `SC2_API_BASE` (optional): Base URL, defaults to `https://screencast2.com`
