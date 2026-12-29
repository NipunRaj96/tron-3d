export default {
  server: { host: '127.0.0.1', proxy: { '/play': { target: 'ws://127.0.0.1:3000', ws: true } } },
  build: {
    rollupOptions: {
      output: {
        // Keep the renderer cached between game updates.
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'renderer'
        },
      },
    },
  },
}
