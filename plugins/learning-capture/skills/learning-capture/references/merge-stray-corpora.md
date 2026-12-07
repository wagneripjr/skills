# Merge stray `.learnings/` folders

Use this when a project has more than one `.learnings/`. Versions before 1.0.1 created the folder in the shell's current directory, so a `cd` started a second corpus. Entries in a stray are never read again, and their ids can repeat ids in the root corpus.

The goal is one corpus at the project root, with every entry kept and every id unique. Work in one project at a time, and change nothing outside it.

## 1. Find the root corpus

```bash
node "<skill-dir>/scripts/bootstrap.mjs" "<project-dir>"
```

- **It prints `corpus: <path>`.** That is `<corpus>`, and its parent is `<root>`.
- **It exits 3 (`absent-by-decision`).** The project chose to keep no corpus, so the strays were created against that decision. Do not create one now. Use the machine-local `learnings.md` described in `SKILL.md` as the destination in step 3, then continue with steps 4 and 5.

## 2. List the strays

```bash
find "<root>" -name node_modules -prune -o -type d -name .learnings -print
```

Leave these alone:

- `<corpus>` itself.
- A folder inside another repository: some directory between it and `<root>` holds a `.git` file or folder. That corpus belongs to the nested repository or submodule.
- Test fixtures and templates that only look like a corpus.

Also look in the folders between `<root>` and the home directory. A `.learnings/` in a folder that holds several projects mixes their entries. Report it to the user instead of editing it, because it is outside this project.

Show the user the list and the entry count of each folder before changing anything:

```bash
node "<skill-dir>/scripts/entries.mjs" list "<stray>"
```

## 3. Move the entries

Take one stray at a time. Append each entry, from its `## [` header up to the next one, to the file of the same name in `<corpus>`. Do not copy the template preamble above the first entry. Keep every field as it is, including `**Logged**` and `**Status**`.

Compare each id with the root corpus first:

| Id in the root corpus | What to do |
|---|---|
| Not there | Append the entry unchanged |
| There, same entry | Skip it, and count it as a duplicate |
| There, different entry | Renumber the stray's entry, as below |

Two entries with different ids that describe the same finding both stay. Link them with `- See Also:`.

**To renumber**, get a new id and append the entry under it before asking for the next one:

```bash
node "<skill-dir>/scripts/entries.mjs" next-id LRN "<corpus>"
```

The new id carries today's date; `**Logged**` still records when the entry was captured. Add `- Renumbered-From: <old id>` under `### Metadata`. This is the only case where an id may change, because leaving both would make every citation of it ambiguous.

Then search for citations of the old id in the project and in the host's per-project memory: `See Also` lines, `<!-- source: ... -->` comments, and `learnings:` frontmatter. Change only those that mean the renumbered entry. Where the text does not make that clear, ask the user.

## 4. Verify

```bash
node "<skill-dir>/scripts/entries.mjs" list "<corpus>" | cut -f1 | sort | uniq -d
```

This must print nothing. The root corpus must also have grown by exactly the strays' entries minus the duplicates you skipped. If either check fails, stop and fix it before deleting anything.

When the destination is the machine-local `learnings.md`, run the same two checks against the folder that holds it. Other notes there do not count as entries.

## 5. Remove the strays

Ask the user first, and name each folder. If a stray holds other files, agree where they go before removing it.

- **Tracked by git:** `git rm -r "<stray>"`, in the same commit as the merged corpus.
- **Untracked, gitignored, or no git:** nothing can restore it after deletion. Move it to a backup outside the project and tell the user the path.

Run the `find` from step 2 again. Only `<corpus>` and the folders you left alone on purpose should remain.
