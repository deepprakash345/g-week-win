import googleSheets from './google-sheet/index.js';
import googleDrive from './google-drive/index.js';
import aep from './aep/index.js';

// Add connector definitions here; the shell, cards and authorization flow are shared.
export default [googleSheets, googleDrive, aep];
