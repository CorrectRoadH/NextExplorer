{
  description = "NextExplorer Linux packages and NixOS service";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/c555305170f8bdcc9d420912c04cdf3d6d61d08c";
  outputs =
    { self, nixpkgs }:
    let
      lib = nixpkgs.lib;
      release = builtins.fromJSON (builtins.readFile ./release.json);
      arches = {
        x86_64-linux = "amd64";
        aarch64-linux = "arm64";
      };
    in
    {
      packages = lib.mapAttrs (
        system: arch:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          src = pkgs.fetchurl {
            url = "https://github.com/CorrectRoadH/NextExplorer/releases/download/${release.tag}/nextexplorer_${release.version}_${arch}.deb";
            sha256 = release.hashes.${arch};
          };
          package = pkgs.callPackage ./package.nix {
            inherit src;
            inherit (release) version;
          };
        in
        {
          default = package;
          nextexplorer = package;
        }
      ) arches;
      nixosModules.default = { pkgs, ... }: {
        imports = [ ./module.nix ];
        services.nextexplorer.package =
          lib.mkDefault
            self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      };
    };
}
