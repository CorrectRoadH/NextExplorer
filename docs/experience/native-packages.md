# Linux host packages

[Download the latest host release](https://github.com/CorrectRoadH/NextExplorer/releases/latest) for Debian 12 or newer and NixOS on amd64 or arm64. The packages include the Vue interface, production dependencies and a private Node 26 runtime. They have no Docker dependency.

## Run as your own account

On Debian, download the matching `.deb` and `SHA256SUMS` into an empty directory. Run these commands there.

```sh
sha256sum --check --ignore-missing SHA256SUMS
sudo apt install ./nextexplorer_*_"$(dpkg --print-architecture)".deb
VOLUME_ROOT="$HOME/NextExplorer" nextexplorer
```

With Nix and flakes enabled, run the published flake directly. It pins nixpkgs and the checksums of both architecture-specific packages.

```sh
nix run 'https://github.com/CorrectRoadH/NextExplorer/releases/latest/download/nextexplorer-nix.tar.gz'
```

Open [localhost:3000](http://127.0.0.1:3000) and set up your administrator account before exposing the service. Create a folder such as `NextExplorer/Books` for your first volume. The process listens on loopback. Authentication is on. The terminal and remote plugin installation are off by default.

Direct invocation uses `~/NextExplorer`, `$XDG_STATE_HOME/nextexplorer` and `$XDG_CACHE_HOME/nextexplorer`. The XDG defaults are `~/.local/state` and `~/.cache`. Use absolute paths for `VOLUME_ROOT`, `CONFIG_DIR` and `CACHE_DIR`. Never put state or cache inside a shared volume.

## Debian service

Installation leaves the service stopped. Set `VOLUME_ROOT=/srv/nextexplorer` in `/etc/default/nextexplorer` and grant the dedicated `nextexplorer` account access to the folders it should manage. Without this override the service uses `/var/lib/nextexplorer/files`.

```sh
sudo systemctl enable --now nextexplorer
systemctl status nextexplorer
```

## NixOS service

Add the release to your system flake inputs. For reproducibility replace `latest/download` with `download/host-vVERSION` using the tag from the release page.

```nix
inputs.nextexplorer.url = "https://github.com/CorrectRoadH/NextExplorer/releases/latest/download/nextexplorer-nix.tar.gz";
```

Include this module in your NixOS configuration, with the flake inputs passed as `inputs`.

```nix
{ inputs, ... }: {
  imports = [ inputs.nextexplorer.nixosModules.default ];
  services.nextexplorer = {
    enable = true;
    volumeRoot = "/srv/nextexplorer";
    address = "127.0.0.1";
    port = 3000;
    # environmentFile = "/run/secrets/nextexplorer";
  };
}
```

Both services store state in `/var/lib/nextexplorer/config` and cache in `/var/cache/nextexplorer`. A direct launch and a service use separate settings and accounts. Before upgrades, let tasks finish, stop the service and back up its state. Install the new package and start the service again. For NixOS update the input lock and rebuild. No existing Docker deployment or data is migrated automatically.

## Host integrations

Use [plugin sources](./plugin-sources) for optional extensions. Neither host package installs VeraCrypt or grants mount privileges. Third-party integrations are maintained separately. Server plugins run with the service account's filesystem access.
