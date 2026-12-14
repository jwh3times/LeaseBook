using System.Text.RegularExpressions;
using Shouldly;

namespace LeaseBook.Tests.Architecture;

/// <summary>
/// Pins the CI cache of the PDF fonts that <c>LeaseBook.Web</c> downloads at build time (#883).
/// <para>
/// <b>Why a test.</b> The build fetches the pinned Noto Sans CJK SC faces into a per-machine folder,
/// and a hosted runner starts with that folder empty. So every CI job that builds the web project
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

    // deploy-dev also builds on the runner, but the deploy workflows are operator-gated and not
    // exercised, so #883 leaves them as they are (the fonts README says it still downloads).
    private const string ExcludedWorkflow = ".github/workflows/deploy-dev.yml";

    // Where the build puts the fonts on a Linux runner: PdfFonts.targets defaults LeaseBookPdfFontCache to
    // LocalApplicationData/LeaseBook/pdf-fonts, which .NET resolves to ~/.local/share there.
    private const string CachedFolder = "~/.local/share/LeaseBook/pdf-fonts";

    // The step every copy must match, without its comment lines. The action may be any commit with
    // its version beside it, so a Dependabot bump, which rewrites every copy at once, passes; that the
    // copies agree with each other is checked separately.
    private static readonly Regex AgreedStep = new(
        "^" + Regex.Escape("      - name: Restore the PDF font cache\n") +
        @"        uses: actions/cache@[0-9a-f]{40} # v\d+\.\d+\.\d+\n" +
        Regex.Escape(
            "        with:\n" +
            "          path: " + CachedFolder + "\n" +
            "          key: pdf-fonts-${{ hashFiles('" + FontTargetsPath + "') }}") + "$");

    // Any dotnet command: most of them build (build, run, test, ef, msbuild, pack, a tool), and a job
    // using the runner's own dotnet is one this test should hear about either way.
    private static readonly Regex DotnetCommand = new(@"\bdotnet\s+[a-z]");

    [Fact]
    public void Every_ci_job_that_sets_up_dotnet_restores_the_font_cache_next()
    {
        var jobs = CiJobs().Where(job => job.SetupDotnetIndex >= 0).ToList();

        // Not vacuous: these are the jobs #883 found building the web project on the runner.
        string[] known =
            ["backend", "schema-drift", "migration-check", "load-fixture", "e2e", "e2e-stand-in",
             "e2e-coverage", "mutation", "update-baselines"];
        known.Except(jobs.Select(job => job.Name)).ShouldBeEmpty("jobs that set up .NET but were not found");

        var missing = jobs
            .Where(job => !AgreedStep.IsMatch(job.Steps.ElementAtOrDefault(job.SetupDotnetIndex + 1) ?? ""))
            .Select(job => $"{job.Workflow} job `{job.Name}`")
            .ToList();

        missing.ShouldBeEmpty(
            "Each CI job that sets up .NET builds LeaseBook.Web, so the step right after actions/setup-dotnet " +
            "must be the PDF font cache step, exactly as the other jobs have it:\n" + string.Join('\n', missing));
    }

    [Fact]
    public void A_ci_job_that_runs_dotnet_sets_it_up()
    {
        // The cache step follows actions/setup-dotnet, so a job that used the runner's own dotnet
        // would build without it and pass the test above unseen.
        var unset = CiJobs()
            .Where(job => job.SetupDotnetIndex < 0 && job.Steps.Any(step => DotnetCommand.IsMatch(step)))
            .Select(job => $"{job.Workflow} job `{job.Name}`")
            .ToList();

        unset.ShouldBeEmpty(
            "A CI job runs dotnet without actions/setup-dotnet, so it never restores the PDF font cache:\n" +
            string.Join('\n', unset));
    }

    [Fact]
    public void Every_font_cache_step_is_the_agreed_step()
    {
        var steps = CiJobs()
            .SelectMany(job => job.Steps.Select(step => (job, step)))
            .Where(pair => pair.step.Contains("actions/cache", StringComparison.Ordinal) &&
                           pair.step.Contains("pdf-fonts", StringComparison.Ordinal))
            .ToList();

        steps.ShouldNotBeEmpty();
        var first = steps[0];
        foreach (var (job, step) in steps)
        {
            AgreedStep.IsMatch(step).ShouldBeTrue(
                $"{job.Workflow} job `{job.Name}`: the font cache step is not the agreed step:\n{step}");
            step.ShouldBe(first.step,
                $"{job.Workflow} job `{job.Name}`: every copy of the font cache step must be identical, " +
                $"action pin included (compare {first.job.Workflow} job `{first.job.Name}`)");
        }
    }

    [Fact]
    public void The_hashed_file_still_declares_the_font_pins()
    {
        // The agreed step's key hashes PdfFonts.targets, so it changes with a pin only while the pins
        // live there.
        var pins = Regex.Matches(FontTargets(),
            @"<LeaseBookDownloadedPdfFont Include=""[^""]+"">\s*<Url>[^<]+</Url>\s*<Sha256>[0-9a-f]{64}</Sha256>");
        pins.Count.ShouldBe(2, $"{FontTargetsPath} should declare both downloaded fonts with a URL and a SHA-256");
    }

    [Fact]
    public void The_cached_folder_is_where_the_build_puts_the_fonts()
    {
        // The first assignment wins while the property is unset, so it must be the LocalApplicationData
        // one, applying whenever that folder exists; the obj/ fallback after it is for systems without.
        var assignments = Regex.Matches(FontTargets(), @"<LeaseBookPdfFontCache\b[^>]*>[^<]*</LeaseBookPdfFontCache>");
        assignments.Count.ShouldBeGreaterThan(0);
        assignments[0].Value.ShouldBe(
            "<LeaseBookPdfFontCache Condition=\"'$(LeaseBookPdfFontCache)' == '' and " +
            "'$([System.Environment]::GetFolderPath(SpecialFolder.LocalApplicationData))' != ''\">" +
            "$([System.Environment]::GetFolderPath(SpecialFolder.LocalApplicationData))/LeaseBook/pdf-fonts" +
            "</LeaseBookPdfFontCache>",
            $"The workflows cache {CachedFolder}, the build's default font folder on Linux");

        // Where the cache runs, check how .NET resolves that folder, not only what the docs say.
        if (OperatingSystem.IsLinux() && Environment.GetEnvironmentVariable("XDG_DATA_HOME") is null or "")
        {
            var home = Environment.GetEnvironmentVariable("HOME").ShouldNotBeNull();
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                .ShouldBe(Path.Combine(home, ".local/share"));
        }
    }

    private sealed record Job(string Workflow, string Name, IReadOnlyList<string> Steps, int SetupDotnetIndex);

    // Every job in the workflows but the excluded one, its steps read without comment or blank lines.
    private static IEnumerable<Job> CiJobs()
    {
        foreach (var file in RepositorySource.Current.FilesUnder(new HashSet<string> { ".yml", ".yaml" }, WorkflowsRoot))
        {
            var workflow = file.RelativePath.Replace('\\', '/');
            if (workflow != ExcludedWorkflow)
            {
                foreach (var job in Jobs(workflow, file.SignificantText))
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
                .Select(step => step.TrimEnd())
                .ToList();
            var setupDotnet = steps.FindIndex(step => step.Contains("uses: actions/setup-dotnet@", StringComparison.Ordinal));
            yield return new Job(workflow, heads[i].Groups[1].Value, steps, setupDotnet);
        }
    }

    // PdfFonts.targets without its XML comments, so a commented-out pin or default never counts.
    private static string FontTargets() =>
        Regex.Replace(RepositorySource.Current.File(FontTargetsPath).Text, "<!--.*?-->", "", RegexOptions.Singleline);
}
