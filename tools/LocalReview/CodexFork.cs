using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

[assembly: InternalsVisibleTo("LocalReview.Tests")]
namespace LocalReview;

internal sealed class NoLocalSessionException : InvalidOperationException;

public sealed class CodexFork : IReadOnlyFork
{
    public async Task<string> AskAsync(string prompt, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var parent = Environment.GetEnvironmentVariable("CODEX_THREAD_ID");
        if (string.IsNullOrWhiteSpace(parent)) throw new NoLocalSessionException();
        var start = new ProcessStartInfo("codex")
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true,
            RedirectStandardError = true, StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8
        };
        foreach (var arg in new[] { "app-server", "--stdio", "-c", "sandbox_mode=\"read-only\"", "-c", "approval_policy=\"never\"" })
            start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Cannot start review server.");
        // Drain diagnostics without echoing potentially sensitive session information.
        var drain = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
        try
        {
            return await Exchange(process.StandardOutput, process.StandardInput, parent, prompt, token);
        }
        finally
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync();
            await drain;
        }
    }

    internal static async Task<string> Exchange(TextReader input, TextWriter output, string parent, string prompt, CancellationToken token)
    {
        async Task Send(object message)
        {
            await output.WriteLineAsync(JsonSerializer.Serialize(message).AsMemory(), token);
            await output.FlushAsync(token);
        }

        async Task<JsonNode> Read()
        {
            var line = await input.ReadLineAsync(token) ?? throw new EndOfStreamException();
            var packet = JsonNode.Parse(line) ?? throw new InvalidDataException();
            if (packet["error"] != null || (packet["id"] != null && packet["method"] != null))
                throw new InvalidOperationException("Server error or unexpected request.");
            return packet;
        }

        async Task<JsonNode> Call(int id, string method, object parameters)
        {
            await Send(new { jsonrpc = "2.0", id, method, @params = parameters });
            while (true)
            {
                var packet = await Read();
                if (packet["id"]?.GetValue<int>() == id)
                    return packet["result"] ?? throw new InvalidDataException();
            }
        }

        await Call(1, "initialize", new { clientInfo = new { name = "local_review", version = "1.0" } });
        await Send(new { jsonrpc = "2.0", method = "initialized" });
        var config = (await Call(2, "config/read", new { }))["config"] ?? throw new InvalidDataException();
        object Disabled(string group) => (config[group]?.AsObject() ?? new JsonObject())
            .ToDictionary(pair => pair.Key, _ => new { enabled = false });
        var fork = await Call(3, "thread/fork", new
        {
            threadId = parent, ephemeral = true, excludeTurns = true, sandbox = "read-only", approvalPolicy = "never",
            config = new
            {
                mcp_servers = Disabled("mcp_servers"), plugins = Disabled("plugins"), web_search = "disabled",
                features = new { shell_tool = false, multi_agent = false }
            }
        });
        var child = fork["thread"]?["id"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(child) || child == parent || fork["sandbox"]?["type"]?.GetValue<string>() != "readOnly" ||
            fork["sandbox"]?["networkAccess"]?.GetValue<bool>() != false || fork["approvalPolicy"]?.GetValue<string>() != "never")
            throw new InvalidOperationException("Cannot confirm a separate read-only fork.");

        var started = await Call(4, "turn/start", new
        {
            threadId = child, input = new[] { new { type = "text", text = prompt } },
            sandboxPolicy = new { type = "readOnly", networkAccess = false }, approvalPolicy = "never"
        });
        var turnId = started["turn"]?["id"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(turnId)) throw new InvalidDataException();

        string? answer = null;
        while (true)
        {
            var packet = await Read();
            var data = packet["params"];
            if (data?["threadId"]?.GetValue<string>() != child) continue;
            switch (packet["method"]?.GetValue<string>())
            {
                case "item/completed" when data["turnId"]?.GetValue<string>() == turnId:
                    if (data["item"]?["type"]?.GetValue<string>() == "agentMessage")
                        answer = data["item"]?["text"]?.GetValue<string>();
                    break;
                case "turn/completed" when (data["turn"]?["id"]?.GetValue<string>() == turnId):
                    if (data["turn"]?["status"]?.GetValue<string>() != "completed" || string.IsNullOrWhiteSpace(answer))
                        throw new InvalidOperationException("No completed answer.");
                    return answer;
            }
        }
    }
}
