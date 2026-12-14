using System.Text.RegularExpressions;
using Shouldly;

namespace LeaseBook.Tests.Architecture;

/// <summary>
/// Pins the CI cache of the PDF fonts that <c>LeaseBook.Web</c> downloads at build time (#883).
/// <para>
/// <b>Why a test.</b> The build fetches the pinned Noto Sans CJK SC faces into a per-machine folder,
/// and a hosted runner starts with that folder empty. So every job that builds the web project
/// restores the folder from the Actions cache, with one step that is copied into each job rather
/// than defined once: Dependabot updates actions pinned in workflow files, but is not documented to
/// reach one pinned inside a local composite action. Copies can drift, and a job that drops the step
/// or caches the wrong folder still goes green by downloading. Nothing downstream would notice, so
/// this test checks every copy.
/// </para>
/// </summary>
public sealed class PdfFontCacheWorkflowTests
{
    private const string WorkflowsRoot = ".github/workflows";
    private const string FontTargetsPath = "src/LeaseBook.Web/Reporting/Fonts/PdfFonts.targets";

    // The deploy workflows are operator-gated and not exercised (#883's brief leaves them as they are).
    private static readonly HashSet<string> ExcludedWorkflows =
        [".github/workflows/deploy-dev.yml", ".github/workflows/deploy-prod.yml"];

    // Where the build puts the fonts on a Linux runner: PdfFonts.targets defaults LeaseBookPdfFontCache to
    // LocalApplicationData/LeaseBook/pdf-fonts, which .NET resolves to ~/.local/share there.
    private const string CachedFolder = "~/.local/share/LeaseBook/pdf-fonts";

    private const string ExpectedStep =
        "      - name: Restore the PDF font cache\n" +
        "        uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0\n" +
        "        with:\n" +
        "          path: " + CachedFolder + "\n" +
        "          key: pdf-fonts-${{ hashFiles('" + FontTargetsPath + "') }}";

    [Fact]
    public void Every_job_that_sets_up_dotnet_restores_the_font_cache_next()
    {
        var jobs = DotnetJobs().ToList();

        // Not vacuous: these are the jobs #883 found building the web project on the runner.
        string[] known =
            ["backend", "schema-drift", "migration-check", "load-fixture", "e2e", "e2e-stand-in",
             "e2e-coverage", "mutation", "update-baselines"];
        known.Except(jobs.Select(job => job.Name)).ShouldBeEmpty("jobs that set up .NET but were not found");

        var missing = jobs
            .Where(job => !IsAgreedStep(job.Steps.ElementAtOrDefault(job.SetupDotnetIndex + 1)))
            .Select(job => $"{job.Workflow} job `{job.Name}`")
            .ToList();

        missing.ShouldBeEmpty(
            "Each job that sets up .NET builds LeaseBook.Web, so the step right after actions/setup-dotnet " +
            "must be the PDF font cache step, exactly as the other jobs have it:\n" + string.Join('\n', missing));
    }

    [Fact]
    public void Every_font_cache_step_is_the_agreed_step()
    {
        var steps = DotnetJobs()
            .SelectMany(job => job.Steps.Select(step => (job, step)))
            .Where(pair => pair.step.Contains("actions/cache@", StringComparison.Ordinal) &&
                           pair.step.Contains("pdf-fonts", StringComparison.Ordinal))
            .ToList();

        steps.ShouldNotBeEmpty();
        foreach (var (job, step) in steps)
        {
            Significant(step).ShouldBe(ExpectedStep,
                $"{job.Workflow} job `{job.Name}`: every copy of the font cache step must be identical");
        }
    }

    [Fact]
    public void The_cache_key_hashes_the_file_that_pins_the_fonts()
    {
        var targets = ReadRepoFile(FontTargetsPath);

        // The key changes when a pin changes because it hashes the file that declares the pins.
        var pins = Regex.Matches(targets,
            @"<LeaseBookDownloadedPdfFont Include=""[^""]+"">\s*<Url>[^<]+</Url>\s*<Sha256>[0-9a-f]{64}</Sha256>");
        pins.Count.ShouldBe(2, $"{FontTargetsPath} should declare both downloaded fonts with a URL and a SHA-256");
    }

    [Fact]
    public void The_cached_folder_is_where_the_build_puts_the_fonts()
    {
        var targets = ReadRepoFile(FontTargetsPath);
        targets.ShouldContain(
            "$([System.Environment]::GetFolderPath(SpecialFolder.LocalApplicationData))/LeaseBook/pdf-fonts</LeaseBookPdfFontCache>",
            customMessage: $"The workflows cache {CachedFolder}, the build's default font folder on Linux");

        // Where the cache runs, check how .NET resolves that folder, not only what the docs say.
        if (OperatingSystem.IsLinux() && Environment.GetEnvironmentVariable("XDG_DATA_HOME") is null or "")
        {
            var home = Environment.GetEnvironmentVariable("HOME").ShouldNotBeNull();
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                .ShouldBe(Path.Combine(home, ".local/share"));
        }
    }

    private sealed record Job(string Workflow, string Name, IReadOnlyList<string> Steps, int SetupDotnetIndex);

    private static IEnumerable<Job> DotnetJobs()
    {
        foreach (var file in RepositorySource.Current.FilesUnder(new HashSet<string> { ".yml", ".yaml" }, WorkflowsRoot))
        {
            var workflow = file.RelativePath.Replace('\\', '/');
            if (ExcludedWorkflows.Contains(workflow))
            {
                continue;
            }

            foreach (var job in Jobs(workflow, file.Text.Replace("\r\n", "\n")))
            {
                if (job.SetupDotnetIndex >= 0)
                {
                    yield return job;
                }
            }
        }
    }

    private static IEnumerable<Job> Jobs(string workflow, string yaml)
    {
        var jobsAt = Regex.Match(yaml, @"^jobs:\s*$", RegexOptions.Multiline);
        if (!jobsAt.Success)
        {
            yield break;
        }

        var body = yaml[jobsAt.Index..];
        var heads = Regex.Matches(body, @"^  ([A-Za-z0-9_-]+):\s*$", RegexOptions.Multiline);
        for (var i = 0; i < heads.Count; i++)
        {
            var end = i + 1 < heads.Count ? heads[i + 1].Index : body.Length;
            var jobText = body[heads[i].Index..end];
            var stepsAt = Regex.Match(jobText, @"^    steps:\s*$", RegexOptions.Multiline);
            if (!stepsAt.Success)
            {
                continue;
            }

            var steps = Regex.Split(jobText[(stepsAt.Index + stepsAt.Length)..], @"\n(?=      - )")
                .Where(step => step.StartsWith("      - ", StringComparison.Ordinal))
                .ToList();
            var setupDotnet = steps.FindIndex(step => step.Contains("uses: actions/setup-dotnet@", StringComparison.Ordinal));
            yield return new Job(workflow, heads[i].Groups[1].Value, steps, setupDotnet);
        }
    }

    // The whole step, not only its name: a step named right that only restores (actions/cache/restore)
    // or caches another folder would keep every job green and save nothing.
    private static bool IsAgreedStep(string? step) =>
        step is not null && Significant(step) == ExpectedStep;

    // The step without its comment and blank lines, so a comment above or inside it never counts.
    private static string Significant(string step) =>
        string.Join('\n', step.Split('\n').Where(line => line.Trim().Length > 0 && !line.TrimStart().StartsWith('#')));

    private static string ReadRepoFile(string relativePath)
        => RepositorySource.Current.File(relativePath).Text;
}
