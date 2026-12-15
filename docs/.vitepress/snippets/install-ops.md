Start in a terminal on macOS or Linux (glibc) with Bash and curl. This command
downloads the **Coleo 1.0.0** install script and installs both `coleo-install`
(the component manager) and `coleo-ops` (the setup wizard) in `~/.local/bin`.
You don't need any Coleo commands installed beforehand.

```sh
curl --proto '=https' --proto-redir '=https' -fsSL \
  https://github.com/sirtimbly/coleo/releases/download/coleo-v1.0.0/install.sh \
  | bash -s -- install ops --version 1.0.0
export PATH="$HOME/.local/bin:$PATH"
command -v coleo-install coleo-ops
```

The last command should print two paths ending in `/coleo-install` and
`/coleo-ops`. If `~/.local/bin` isn't already on your `PATH`, add the
`export` line to your shell profile for future terminals.

The wizard installs the remaining components when you confirm setup.
If the [1.0 release assets](https://github.com/sirtimbly/coleo/releases)
aren't available yet, use the [source setup](../development/run-from-source#run-the-setup-wizard-from-source).
