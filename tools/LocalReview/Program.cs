using AiBlogResearch.Review;
using LocalReview;
using Microsoft.Extensions.DependencyInjection;

var services = new ServiceCollection().AddCodexReview().AddSingleton<ReviewCatalog>();
using var host = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
var catalog = host.GetRequiredService<ReviewCatalog>();
if (args.Length != 1 || !Console.IsInputRedirected)
{
    foreach (var choice in catalog.Choices) Console.WriteLine($"{choice.Id}  {choice.DisplayName}");
    Console.WriteLine("Pass a provider ID and pipe a question on line one followed by optional source evidence.");
    return args.Length == 0 ? 0 : 1;
}
using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
Console.CancelKeyPress += (_, e) => { e.Cancel = true; timeout.Cancel(); };
try
{
    if (!catalog.Choices.Any(c => string.Equals(c.Id, args[0], StringComparison.OrdinalIgnoreCase)))
    {
        Console.Error.WriteLine("Unknown provider. Run without arguments to list provider IDs.");
        return 1;
    }
    var buffer = new char[68003];
    int count = await Console.In.ReadBlockAsync(buffer.AsMemory(), timeout.Token);
    if (count == buffer.Length)
    {
        Console.Error.WriteLine("Input too long. Limit the question to 4,000 characters and evidence to 64,000.");
        return 1;
    }
    using var text = new StringReader(new string(buffer, 0, count));
    var request = new ReviewRequest(text.ReadLine() ?? "", text.ReadToEnd());
    if (string.IsNullOrWhiteSpace(request.Question))
    {
        Console.Error.WriteLine("The first line must contain a question. In PowerShell start the block with & { to execute it.");
        return 1;
    }
    if (request.Question.Length > 4000 || request.Evidence.Length > 64000)
    {
        Console.Error.WriteLine(request.Question.Length > 4000 ? "Question exceeds 4,000 characters." : "Evidence exceeds 64,000 characters.");
        return 1;
    }
    var answer = await catalog.ReviewAsync(args[0], request, timeout.Token);
    Console.WriteLine(new string(answer.Where(c => !char.IsControl(c) || c is '\n' or '\t').ToArray()));
    return 0;
}
catch (Exception e)
{
    Console.Error.WriteLine(e switch
    {
        OperationCanceledException => "Review cancelled or timed out.",
        NoLocalSessionException => "CODEX_THREAD_ID is missing. Run from a Codex-launched shell with access to the selected session.",
        System.ComponentModel.Win32Exception { NativeErrorCode: 2 } => "Review executable not found. Check that the provider CLI is on PATH.",
        _ => "Read-only review unavailable. Check the local session, CLI version, sign-in and sandbox policy."
    });
    return 1;
}
