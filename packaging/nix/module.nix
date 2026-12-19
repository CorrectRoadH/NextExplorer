{ config, lib, ... }:
let
  cfg = config.services.nextexplorer;
in
{
  options.services.nextexplorer = {
    enable = lib.mkEnableOption "NextExplorer file manager";
    package = lib.mkOption { type = lib.types.package; };
    volumeRoot = lib.mkOption {
      type = lib.types.path;
      default = "/var/lib/nextexplorer/files";
    };
    address = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
    };
    port = lib.mkOption {
      type = lib.types.port;
      default = 3000;
    };
    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
    };
  };
  config = lib.mkIf cfg.enable {
    users.groups.nextexplorer = { };
    users.users.nextexplorer = {
      isSystemUser = true;
      group = "nextexplorer";
      home = "/var/lib/nextexplorer";
    };
    systemd.services.nextexplorer = {
      description = "NextExplorer file manager";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        ADDRESS = cfg.address;
        PORT = toString cfg.port;
        VOLUME_ROOT = toString cfg.volumeRoot;
        CONFIG_DIR = "/var/lib/nextexplorer/config";
        CACHE_DIR = "/var/cache/nextexplorer";
      };
      serviceConfig = {
        User = "nextexplorer";
        Group = "nextexplorer";
        StateDirectory = "nextexplorer";
        CacheDirectory = "nextexplorer";
        StateDirectoryMode = "0700";
        CacheDirectoryMode = "0700";
        ExecStart = lib.getExe cfg.package;
        UMask = "0077";
        NoNewPrivileges = true;
        PrivateTmp = true;
        ProtectSystem = "full";
        Restart = "on-failure";
      }
      // lib.optionalAttrs (cfg.environmentFile != null) { EnvironmentFile = cfg.environmentFile; };
    };
  };
}
