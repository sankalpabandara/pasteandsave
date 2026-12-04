// Copy to ecosystem.config.cjs on the server (that name is not committed: it
// holds the bot's phone number) and fill in BOT_NUMBER.
module.exports = {
  apps: [
    {
      name: "pasteandsave-wabot",
      script: "index.mjs",
      cwd: "/opt/wabot",
      time: true,
      max_memory_restart: "400M",
      restart_delay: 5000,
      env: {
        NODE_ENV: "production",
        // The spare number, country code first, digits only. Needed only to
        // link; afterwards the saved session is used.
        BOT_NUMBER: "",
        STICKER_STORE_DIR: "/var/lib/pasteandsave/stickers",
        WABOT_AUTH_DIR: "/var/lib/pasteandsave/wabot-auth",
        WABOT_STATE_FILE: "/var/lib/pasteandsave/wabot-state.json",
      },
    },
  ],
};
