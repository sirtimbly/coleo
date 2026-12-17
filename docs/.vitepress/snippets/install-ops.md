On macOS or Linux (glibc), run this in a terminal to install **Coleo 1.0.0**:

```sh
curl --proto '=https' --proto-redir '=https' -fsSL \
  https://github.com/sirtimbly/coleo/releases/download/coleo-v1.0.0/install.sh \
  | bash -s -- install ops --version 1.0.0
export PATH="$HOME/.local/bin:$PATH"
```

This installs `coleo-install` (the component manager) and `coleo-ops` (the
setup wizard) in `~/.local/bin`. The wizard installs the remaining components
when you confirm setup.

To verify the installation, run `command -v coleo-install coleo-ops`. You
should see two paths. Add the `export` line to your shell profile if you need
it in future terminals.

If the [1.0 release assets](https://github.com/sirtimbly/coleo/releases)
aren't available yet, use the [source setup](../development/run-from-source#run-the-setup-wizard-from-source).
