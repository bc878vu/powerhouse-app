import { requestFirebase } from "./services/firebaseDataStore";
import { listPanels, subscribeToPanels } from "./services/firebasePanelStore";

// Panel screens were written against an axios-style { data } response.
// requestFirebase returns the payload directly, so wrap it here; without
// this every panel screen read response.data.panels as undefined and the
// map/editor showed no panels and no routes at all.
const wrap = async (promise) => ({ data: await promise });

const FirebaseAPI = {
  get: (url, config = {}) => wrap(requestFirebase("GET", url, undefined, config?.params || {})),
  post: (url, data, config = {}) => wrap(requestFirebase("POST", url, data, config?.params || {})),
  put: (url, data, config = {}) => wrap(requestFirebase("PUT", url, data, config?.params || {})),
  patch: (url, data, config = {}) => wrap(requestFirebase("PATCH", url, data, config?.params || {})),
  delete: (url, config = {}) => wrap(requestFirebase("DELETE", url, undefined, config?.params || {})),
  subscribeToPanels
};

export { listPanels };
export default FirebaseAPI;
