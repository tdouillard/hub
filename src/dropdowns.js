/* Rounded dropdowns for every <select class="select"> of the hub. The component itself lives in the shared Pebble style package
   (pebble/src/dropdown.js, copied into vendor/pebble/ by `npm run vendor`); this file only turns it on, with the raised look
   the hub's toolbars and tables use. */
import { initDropdowns, refreshDropdowns } from '../vendor/pebble/dropdown.js';

if (typeof document !== 'undefined') initDropdowns({ selector: 'select.select', variant: 'raised' });

/* Re-reads the labels after the page sets select values from code (the language picker). */
export const refreshSelects = refreshDropdowns;
