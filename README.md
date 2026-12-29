# github-panel

A GitHub integration panel.

Derived from Pulsar's [`github`](https://github.com/pulsar-edit/github) package, keeping only the GitHub-forge features (pull requests, reviews, issues).

## Features

- **Pull requests**: open and inspect pull requests with Overview, Build Status, Commits, and Files Changed tabs, with Unified or Side by Side diffs.
- **Code reviews**: view review comments and threads directly in the editor, with Unified or Side by Side review context.
- **Comment decorations**: show review comments as inline decorations on the current branch.
- **Issue/PR opener**: open any issue or pull request by URL.
- **Repository management**: create and publish repositories to GitHub.

![Read a public upstream issue and its discussion without leaving the editor.](.github/demo.png)

## Installation

To install `github-panel` search for it in the Install pane of the Lumine settings, or run the command `lumine --install lumine-code/github-panel`.

Git operations use the editor's repository API, and pull request diffs use the renderer provided by git-panel.

## Commands

Commands available in `lumine-workspace`:

- `github-panel:toggle`: show or hide the GitHub panel,
- `github-panel:toggle-focus`: focus the GitHub panel, or return focus to the editor,
- `github-panel:open-issue-or-pull-request`: open an issue or PR by URL,
- `github-panel:create-repository`: create a new GitHub repository and clone it into a new local folder,
- `github-panel:publish-repository`: publish the selected folder or the center document's repository to GitHub,
- `github-panel:logout`: remove stored GitHub token,
- `github-panel:show-rate-limit`: show the current GitHub API rate limit in a notification.

Commands available in `.github-panel-Reviews`:

- `github-panel:more-context`: show more review context,
- `github-panel:less-context`: show less review context,
- `github-panel:submit-comment`: submit review comment.

## Usage

The Build Status tab renders TeX equations in check run summaries with Lumine's local MathJax renderer. Use `$x^2$` inline, `$$` above and below a displayed equation or a fenced `math` block. Issue descriptions, pull request descriptions and review comments keep GitHub's own formatting.

Create GitHub Repository creates an empty repository on GitHub and clones it locally. Publish Repository on GitHub uses the selected Tree View folder when the tree has focus, or the path of the center document, including notebooks and other file-backed views. A selected file uses its containing folder; a folder inside an existing Git repository uses that repository's root. Several selected folders require choosing one in the dialog. With no path, choose the local folder manually. Publishing initializes a folder when needed, adds the new GitHub remote and pushes existing commits; it never creates a commit, and a repository without commits is left ready for its first commit and push.

Review drafts retain their complete source while editing. Posting accepts up to 65,536 UTF-16 units per comment; repository names, remote names and URLs accept 4,096 units, and local paths accept 32,768. Oversized fields show an error and disable submission until shortened. Collapsing a review preserves its draft, and a failed or superseded submission never replaces a newer edit.

## Customization

Override the package custom properties in your `styles.css` to adjust the issue and pull request state colors and the diff colors of suggested changes:

```css
:root {
  --github-panel-color-green: var(--text-color-success);
  --github-panel-color-purple: var(--text-color-info);
  --github-panel-diff-added: color-mix(in srgb, var(--syntax-color-added) 22%, transparent);
  --github-panel-diff-deleted: color-mix(in srgb, var(--syntax-color-removed) 22%, transparent);
}
```

## Services

- `background-tips.provider`: provided to teach the package's headline workflow on the empty workspace.
- `git-center.repository-setup`: consumed optionally to open the local initialize and clone dialogs.
- `tree-view.selection`: consumed optionally to capture the selected paths for publishing.
- `git-panel`: consumed optionally to open the local Git tab.
- `git-panel.diff`: consumed to render pull request changes and review context in shared native layouts.
- [`git.commit-links`](docs/git.commit-links.md): provided to resolve GitHub commit URLs from core remote records.

## Contributing

Got ideas to make this package better, found a bug, or want to help add new features? Just drop your thoughts on GitHub. Any feedback is welcome!
