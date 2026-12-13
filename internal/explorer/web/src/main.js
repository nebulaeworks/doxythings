/**
 * @file
 * The entry point: starts the application once the page has loaded.
 */
import { App } from './app/App.js';

window.addEventListener('DOMContentLoaded', () => new App(window).start());
