{
  lib,
  stdenv,
  src,
  version,
  binutils,
  patchelf,
  coreutils,
  perl,
  ripgrep,
  rclone,
  rsync,
  _7zz,
}:
stdenv.mkDerivation {
  pname = "nextexplorer";
  inherit src version;
  nativeBuildInputs = [
    binutils
    patchelf
  ];
  dontUnpack = true;
  dontStrip = true;
  dontPatchELF = true;
  installPhase = ''
    runHook preInstall
    ar p "$src" data.tar.xz | tar -xJ ./usr/lib/nextexplorer ./usr/bin/nextexplorer
    mkdir -p "$out"
    mv usr/bin usr/lib "$out/"
    app="$out/lib/nextexplorer"
    chmod -R u+w "$out"
    libdir="${
      lib.makeLibraryPath [
        stdenv.cc.cc.lib
        stdenv.cc.libc
      ]
    }"
    patchelf --set-interpreter "$(cat $NIX_CC/nix-support/dynamic-linker)" --set-rpath "$libdir" "$app/bin/node"
    ln -s ${_7zz}/bin/7zz "$app/bin/7z"
    substituteInPlace "$out/bin/nextexplorer" \
      --replace-fail '/usr/lib/nextexplorer' "$app" \
      --replace-fail '/usr/sbin:/sbin' '${
        lib.makeBinPath [
          coreutils
          perl
          ripgrep
          rclone
          rsync
        ]
      }'
    (cd "$app"; bin/node -e 'require("better-sqlite3")(":memory:").close(); require("sharp"); require("@homebridge/node-pty-prebuilt-multiarch")')
    runHook postInstall
  '';
  meta.mainProgram = "nextexplorer";
  meta.platforms = [
    "x86_64-linux"
    "aarch64-linux"
  ];
}
