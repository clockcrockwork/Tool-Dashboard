/** Design Pattern Gallery の入口（gallery.html）。`npm run gallery` で開く。本番ビルド（index.html）には入らない。 */
import { createApp } from 'vue';
import '../app/styles/fonts';
import './gallery-index.css';
import GalleryApp from './GalleryApp.vue';

createApp(GalleryApp).mount('#gallery');
