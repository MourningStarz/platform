import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: { input: { plain: 'plain.html', tailwind: 'tailwind.html' } },
  },
  plugins: [react(), tailwindcss()],
})
