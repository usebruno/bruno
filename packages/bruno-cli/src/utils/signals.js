// `bru` is PID 1 in Docker, and PID 1 ignores any signal it has no handler for.
const EXIT_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

let shutdown = null;

const installShutdownDefaults = () => Object.keys(EXIT_CODES).forEach((signal) => {
  process.on(signal, async () => {
    if (!shutdown) {
      process.exit(EXIT_CODES[signal]);
    }
    await shutdown(signal);
  });
});

// Delegates rather than re-registering: swapping a listener drops an already-delivered signal.
const onShutdown = (handler) => {
  shutdown = handler;
};

module.exports = { installShutdownDefaults, onShutdown };
