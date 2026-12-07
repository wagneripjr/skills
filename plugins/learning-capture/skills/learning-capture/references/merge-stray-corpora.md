# Merge stray `.learnings/` folders

Use this when a project has more than one `.learnings/`. Versions before 1.0.1 created the folder in the shell's current directory, so a `cd` started a second corpus. Versions before 1.1.0 gave each linked worktree its own. Entries in a stray are never read again, and their ids can repeat ids in the root corpus.

The goal is one corpus at the project root, with every entry kept and every id unique. Work in one project at a time, and change nothing outside it.

## 1. Find the root corpus

```bash
node "<skill-dir>/scripts/bootstrap.mjs" "<project-dir>"
```

- **It prints `corpus: <path>`.** That is `<corpus>`, and its parent is `<root>`.
- **It exits 3 (`absent-by-decision`).** The project chose to keep no corpus, so `<root>` is the folder it names, and the strays were created against that decision. Do not create one now. The append step writes to the machine-local folder that bootstrap prints as `machine-local:`. Read `<corpus>` as that folder, and continue.

## 2. List the strays

```bash
find "<root>" -name node_modules -prune -o -type d -name .learnings -print
```

`find` looks only below the root, and a linked worktree is usually a sibling folder. In a git repository, list the worktrees too, and check each one for a `.learnings/`:

```bash
git -C "<root>" worktree list
```

Leave these alone:

- `<corpus>` itself.
- A folder inside another repository: some directory between it and `<root>` holds a `.git` file or folder. That corpus belongs to the nested repository or submodule. A linked worktree of this repository is not one of these, wherever it sits.
- Test fixtures and templates that only look like a corpus.

Also look in the folders between `<root>` and the home directory. A `.learnings/` in a folder that holds several projects mixes their entries. Report it to the user instead of editing it, because it is outside this project.

Show the user the list and the entry count of each folder, `<corpus>` included, before changing anything:

```bash
node "<skill-dir>/scripts/entries.mjs" list "<stray>"
```

## 3. Move the entries

Take one stray at a time, and compare each id with the root corpus first:

| Id in the root corpus | What to do |
|---|---|
| Not there | Move it with `--keep-ids` |
| There, same entry | Skip it, and count it as a duplicate. If the stray has a newer status, counter or Resolution, first copy that into the root corpus's entry |
| There, different entry | Renumber the stray's entry, as below |

Put the entries to move, each from its `## [` header up to the next one, in a temporary file outside the project, without the template preamble. Keep every field as it is, including `**Logged**` and `**Status**`. Then pass the file to the append step:

```bash
node "<skill-dir>/scripts/append.mjs" --keep-ids "<project-dir>" < "<entries-file>"
```

It keeps each id, and refuses an entry whose id `<corpus>` already holds.

**A linked worktree with a tracked corpus** holds a copy of the main corpus, so most of its entries are duplicates. Compare the two entry by entry, not by id alone: an id in both can belong to two different findings. Entries nobody committed exist only there.

Two entries with different ids that describe the same finding both stay. Link them with `- See Also:`.

**To renumber**, cut the id in the header down to its type, so `## [LRN-20250110-002] insight` becomes `## [LRN] insight`. Add `- Renumbered-From: <old id>` under `### Metadata`, and pass the entry to the append step without `--keep-ids`. It prints the new id, which carries today's date; `**Logged**` still records when the entry was captured. If it refuses an old category or status, use the nearest allowed one and note the old value under `### Metadata`. If it refuses a consumer field such as `**Verdict**`, a consumer already cites that entry: leave it in the stray, keep that folder, and tell the user. This is the only case where an id may change, because leaving both would make every citation of it ambiguous.

Then search for citations of the old id in the project and in the host's per-project memory: `See Also` lines, `<!-- source: ... -->` comments, and `learnings:` frontmatter. Change only those that mean the renumbered entry. Where the text does not make that clear, ask the user.

## 4. Verify

```bash
node "<skill-dir>/scripts/entries.mjs" list "<corpus>" | cut -f1 | sort | uniq -d
```

This must print nothing. The root corpus must also have grown by exactly the strays' entries minus the duplicates you skipped. If either check fails, stop and fix it before deleting anything.

## 5. Remove the strays

Ask the user first, and name each folder. If a stray holds other files, agree where they go before removing it.

- **A tracked corpus in a linked worktree:** `git -C "<worktree>" restore --staged --worktree .learnings`. That drops the uncommitted entries you just moved and leaves the branch as it was. Move any file that `git -C "<worktree>" status --short .learnings` still lists to a backup outside the project. Never `git rm` it: the deletion would reach the main corpus when the branch merges.
- **Tracked by git, anywhere else:** `git -C "<root>" rm -rf "<stray>"`, in the same commit as the merged corpus.
- **Untracked, gitignored, or no git:** nothing can restore it after deletion. Move it to a backup outside the project and tell the user the path.

Run the search from step 2 again. Only `<corpus>`, the committed copies in linked worktrees and the folders you left alone on purpose should remain.
