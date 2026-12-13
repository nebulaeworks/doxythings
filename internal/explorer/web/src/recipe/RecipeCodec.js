import { Recipe } from './Recipe.js';
import { RecipeSettings } from './RecipeSettings.js';

/**
 * Turns a recipe into text that fits in a URL fragment, and back, so a view
 * can be shared as a link.
 */
export class RecipeCodec {
  /**
   * Encode a recipe as URL-safe text.
   *
   * @param {Recipe} recipe The recipe.
   * @return {string} Base64url text of the recipe's JSON, leaving out the
   * settings that have their default values.
   */
  static encode(recipe) {
    const data = recipe.toJSON();
    for (const [key, value] of Object.entries(RecipeSettings.DEFAULTS))
      if (JSON.stringify(data[key]) === JSON.stringify(value)) delete data[key];
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /**
   * Decode text produced by encode.
   *
   * @param {string} text The encoded recipe.
   * @return {Recipe} The recipe.
   * @throws {Error} When the text is not a valid, supported recipe.
   */
  static decode(text) {
    const padded =
      text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return Recipe.fromJSON(JSON.parse(new TextDecoder().decode(bytes)));
  }
}
