# Adventure 2 Deluxe gift installer

Run `npm run build:gift` from the repository root with the npm dependencies, Go 1.25+ and Python 3 (python command) available. On Windows the build also recognizes a local Go SDK in node_modules/go. The output is `dist/Christmas Present.tar.gz`. Share just this archive.

## Mac edition

Use the same build prerequisites and run `npm run build:gift:mac`. Send `dist/Christmas Present - Mac.zip` to a Mac running macOS 13 or later (Intel or Apple silicon). The bundle has no Apple Developer ID or notarization. macOS may require approval on first launch.

Extract the ZIP, open Christmas Present.app, then click Open. The installer opens the default browser and installs the game at `~/Applications/Adventure 2 Deluxe.app`. Launch that app for later sessions. Type save and wait for confirmation, then use Quit game to end the session. Local saves are in `~/Library/Application Support/Adventure 2 Deluxe/Saves`. Updates leave this folder intact.

## Opening the Linux gift

On a 64-bit x86 Linux desktop, extract the archive and run Present. If the file manager does not launch executables, open a terminal in the extracted folder and run `./Present`. The installer opens the default browser via xdg-open and also prints the local address for manual use. Keep the launcher running during play.

Click Open to install for the current account and begin playing. The installer writes the executable to ~/.local/bin/adventure-2-deluxe and adds a desktop entry under the user data directory. Launch Adventure 2 Deluxe from the applications menu for future sessions. The installed game skips the gift. Reopening the same archive also skips the gift when the installed files match.

## Saves and updates

Type save and wait for confirmation before closing. Choose Load Game and enter the character name to continue. One JSON file per case-insensitive name lives in $XDG_DATA_HOME/adventure-2-deluxe/saves (normally ~/.local/share/adventure-2-deluxe/saves). Back up this folder before updating.

Extract and run a newly built Present to replace the executable and desktop entry. To uninstall, remove ~/.local/bin/adventure-2-deluxe and the applications/adventure-2-deluxe.desktop entry in the user data directory. Saves remain separate.
