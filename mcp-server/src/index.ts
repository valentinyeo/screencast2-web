/**
 * Screencast2 MCP Server
 *
 * Exposes screenshot upload functionality to Claude Code via MCP protocol.
 * Uses stdio transport - configure in ~/.mcp.json to run with bun.
 *
 * Tools:
 * - upload_screenshot: Upload an image file to Cloudflare R2
 * - list_screenshots: List recent screenshots from Cloudflare R2
 * - delete_screenshot: Delete a screenshot from Cloudflare R2
 * - get_screenshot_url: Get the public URL for a screenshot ID
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { readFile } from "fs/promises";
import { basename, extname } from "path";

// Configuration
const API_BASE = process.env.SC2_API_BASE || "https://screencast2.com";
const UPLOAD_SECRET = process.env.SC2_UPLOAD_SECRET || "";

// Generate a short random ID for screenshots
function generateId(length = 8): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Upload screenshot to Cloudflare R2
async function uploadScreenshot(
  filePath: string,
  customId?: string
): Promise<{ success: boolean; url?: string; id?: string; error?: string }> {
  if (!UPLOAD_SECRET) {
    return { success: false, error: "SC2_UPLOAD_SECRET environment variable not set" };
  }

  try {
    // Read the file
    const fileBuffer = await readFile(filePath);
    const fileName = basename(filePath);
    const ext = extname(fileName).toLowerCase();

    // Validate it's an image
    if (![".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
      return { success: false, error: `Unsupported file type: ${ext}. Supported: png, jpg, jpeg, gif, webp` };
    }

    // Generate ID
    const id = customId || generateId();

    // Create form data
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: `image/${ext.slice(1)}` });
    formData.append("screenshot", blob, `${id}.png`);
    formData.append("id", id);

    // Upload to Cloudflare
    const response = await fetch(`${API_BASE}/api/upload-screenshot`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${UPLOAD_SECRET}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `Upload failed (${response.status}): ${errorText}` };
    }

    const result = await response.json() as { success: boolean; url: string; id: string };
    return { success: true, url: result.url, id: result.id };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

// Upload screenshot from base64 data
async function uploadScreenshotBase64(
  base64Data: string,
  customId?: string
): Promise<{ success: boolean; url?: string; id?: string; error?: string }> {
  if (!UPLOAD_SECRET) {
    return { success: false, error: "SC2_UPLOAD_SECRET environment variable not set" };
  }

  try {
    // Decode base64
    const buffer = Buffer.from(base64Data, "base64");
    const id = customId || generateId();

    // Create form data
    const formData = new FormData();
    const blob = new Blob([buffer], { type: "image/png" });
    formData.append("screenshot", blob, `${id}.png`);
    formData.append("id", id);

    // Upload to Cloudflare
    const response = await fetch(`${API_BASE}/api/upload-screenshot`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${UPLOAD_SECRET}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `Upload failed (${response.status}): ${errorText}` };
    }

    const result = await response.json() as { success: boolean; url: string; id: string };
    return { success: true, url: result.url, id: result.id };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

// List screenshots from dedicated API endpoint
async function listScreenshots(): Promise<{
  success: boolean;
  screenshots?: Array<{ id: string; filename: string; date: string; size: number; url: string }>;
  error?: string;
}> {
  if (!UPLOAD_SECRET) {
    return { success: false, error: "SC2_UPLOAD_SECRET environment variable not set" };
  }

  try {
    const response = await fetch(`${API_BASE}/api/list-screenshots`, {
      headers: {
        Authorization: `Bearer ${UPLOAD_SECRET}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `List failed (${response.status}): ${errorText}` };
    }

    const data = await response.json() as {
      success: boolean;
      count: number;
      screenshots: Array<{ id: string; filename: string; date: string; size: number; url: string }>;
    };

    return { success: true, screenshots: data.screenshots };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

// Delete screenshot
async function deleteScreenshot(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(`${API_BASE}/api/admin/delete-screenshots`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ids: [id] }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `Delete failed (${response.status}): ${errorText}` };
    }

    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

// MCP Server
const server = new Server(
  {
    name: "screencast2",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "upload_screenshot",
        description:
          "Upload an image file (PNG, JPG, GIF, WEBP) to Cloudflare R2 and get a public URL. Use this to share screenshots with Valentin or store images for reference.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description:
                "Absolute path to the image file on disk (e.g., /home/valentin/screenshots/example.png)",
            },
            custom_id: {
              type: "string",
              description:
                "Optional custom ID for the screenshot URL. If not provided, a random 8-character ID will be generated.",
            },
          },
          required: ["file_path"],
        },
      },
      {
        name: "upload_screenshot_base64",
        description:
          "Upload an image from base64-encoded data to Cloudflare R2. Useful when you have image data in memory rather than a file path.",
        inputSchema: {
          type: "object",
          properties: {
            base64_data: {
              type: "string",
              description:
                "Base64-encoded image data (without data URL prefix). The image will be uploaded as PNG.",
            },
            custom_id: {
              type: "string",
              description:
                "Optional custom ID for the screenshot URL. If not provided, a random 8-character ID will be generated.",
            },
          },
          required: ["base64_data"],
        },
      },
      {
        name: "list_screenshots",
        description:
          "List recent screenshots uploaded to Cloudflare R2. Returns IDs and URLs for all screenshots.",
        inputSchema: {
          type: "object",
          properties: {},
          required: [],
        },
      },
      {
        name: "delete_screenshot",
        description:
          "Delete a screenshot from Cloudflare R2 by its ID (e.g., 'abc12345.png' or just 'abc12345').",
        inputSchema: {
          type: "object",
          properties: {
            id: {
              type: "string",
              description:
                "The screenshot ID to delete (e.g., 'abc12345.png' or 'abc12345')",
            },
          },
          required: ["id"],
        },
      },
      {
        name: "get_screenshot_url",
        description:
          "Get the public URL for a screenshot ID. Useful for referencing previously uploaded screenshots.",
        inputSchema: {
          type: "object",
          properties: {
            id: {
              type: "string",
              description:
                "The screenshot ID (e.g., 'abc12345')",
            },
          },
          required: ["id"],
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "upload_screenshot": {
        const filePath = args?.file_path as string;
        const customId = args?.custom_id as string | undefined;

        if (!filePath) {
          throw new Error("file_path is required");
        }

        const result = await uploadScreenshot(filePath, customId);

        if (!result.success) {
          return {
            content: [{ type: "text", text: `Error: ${result.error}` }],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text: `Screenshot uploaded successfully!\n\nURL: ${result.url}\nID: ${result.id}`,
            },
          ],
        };
      }

      case "upload_screenshot_base64": {
        const base64Data = args?.base64_data as string;
        const customId = args?.custom_id as string | undefined;

        if (!base64Data) {
          throw new Error("base64_data is required");
        }

        const result = await uploadScreenshotBase64(base64Data, customId);

        if (!result.success) {
          return {
            content: [{ type: "text", text: `Error: ${result.error}` }],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text: `Screenshot uploaded successfully!\n\nURL: ${result.url}\nID: ${result.id}`,
            },
          ],
        };
      }

      case "list_screenshots": {
        const result = await listScreenshots();

        if (!result.success) {
          return {
            content: [{ type: "text", text: `Error: ${result.error}` }],
            isError: true,
          };
        }

        if (!result.screenshots || result.screenshots.length === 0) {
          return {
            content: [{ type: "text", text: "No screenshots found." }],
          };
        }

        const formatted = result.screenshots
          .map((s) => `- ${s.id}: ${s.url}`)
          .join("\n");

        return {
          content: [
            {
              type: "text",
              text: `Found ${result.screenshots.length} screenshot(s):\n\n${formatted}`,
            },
          ],
        };
      }

      case "delete_screenshot": {
        let id = args?.id as string;

        if (!id) {
          throw new Error("id is required");
        }

        // Ensure ID has .png extension for delete endpoint
        if (!id.endsWith(".png")) {
          id = `${id}.png`;
        }

        const result = await deleteScreenshot(id);

        if (!result.success) {
          return {
            content: [{ type: "text", text: `Error: ${result.error}` }],
            isError: true,
          };
        }

        return {
          content: [{ type: "text", text: `Screenshot ${id} deleted successfully.` }],
        };
      }

      case "get_screenshot_url": {
        let id = args?.id as string;

        if (!id) {
          throw new Error("id is required");
        }

        // Add .png extension if not present
        if (!id.endsWith(".png")) {
          id = `${id}.png`;
        }

        const url = `${API_BASE}/${id}`;
        return {
          content: [{ type: "text", text: `Screenshot URL: ${url}` }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: "text", text: `Error: ${message}` }],
      isError: true,
    };
  }
});

// Start MCP server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[screencast2-mcp] MCP server running");
}

main().catch(console.error);
