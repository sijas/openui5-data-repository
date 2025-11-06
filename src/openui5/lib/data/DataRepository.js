

sap.ui.define([
    "sap/ui/model/json/JSONModel",
    "sap/base/Log",
    "./DataRepositoryHeader",
    "sap/m/MessageBox",
    "sap/ui/model/ChangeReason"
], function (JSONModel, Log, DataRepositoryHeader, MessageBox, ChangeReason) {
    'use strict';

    const logger = Log.getLogger("openui5.lib.data.DataRepository");
    let _authorizationHeader, _aPendingRequests = {
        POST: [],
        GET: [],
        PUT: [],
        DELETE: []
    };

    const DataRepository = JSONModel.extend("openui5.lib.data.DataRepository", {
        metadata: {
            library: "openui5.lib.data",
            publicMethods: [
                'create',
                'read',
                'update',
                'delete',
                'setAuthorizationHeader',
                'getDifferences',
                'getOriginalData',
                'resetChanges',
                'hasPendingChanges',
                'getPendingChanges',
                'getItemDifference',
                'isItemModified',
                'submitChanges',
                'isCollectionFullyLoaded',
                'refreshCollection'
            ],
        },
        constructor: function (sSettings) {
            // remove the last / from serviceUrl if exists
            this._sServiceUrl = sSettings?.serviceUrl?.replace(/\/$/, "");
            logger.info("Data Repository instance created");
            JSONModel.apply(this);
            this._loadedPaths = new Set(); // Track which paths were auto-loaded
            this._originalData = new JSONModel(); // Store original backend data for diff tracking
            this._userChanges = {}; // Track user changes separately
            this._isBackendUpdate = false; // Flag to distinguish backend vs user changes
            this._collectionStatus = {}; // Track collection loading status: 'full' | 'partial'

            // Attach to property change event to automatically track user changes
            this.attachPropertyChange(this._onPropertyChange, this);
        },
        bindList: function (sPath, oContext) {
            if (!this._loadedPaths.has(sPath) || this._collectionStatus[sPath] !== 'full') {
                this._loadedPaths.add(sPath);
                // Force reload if collection is only partially loaded
                if (this._collectionStatus[sPath] === 'partial') {
                    logger.info("Refreshing partially loaded collection for bindList: " + sPath);
                }
                // show error in message box as well
                this.read(sPath).catch((err) => {
                    Log.error("Auto-read failed", err);
                    MessageBox.error("Failed to load data for path: " + sPath);
                });
            }
            return JSONModel.prototype.bindList.apply(this, arguments);
        },
        bindProperty: function (sPath, oContext, mParameters) {
            // if (!this._loadedPaths.has(sPath) && !sPath.includes("/")) {
            //     this._loadedPaths.add(sPath);
            //     this.read(sPath).catch((err) => Log.error("Auto-read failed", err));
            // }
            return JSONModel.prototype.bindProperty.apply(this, arguments);
        }
    });

    DataRepository.prototype.createBindingContext = function (sPath, oContext, mParameters, fnCallBack) {
        // optional parameter handling
        if (typeof oContext == "function") {
            fnCallBack = oContext;
            oContext = null;
        }
        if (typeof mParameters == "function") {
            fnCallBack = mParameters;
            mParameters = null;
        }
        // resolve path and create context
        var sContextPath = this.resolve(sPath, oContext),
            oNewContext = (sContextPath == undefined) ? undefined : this.getContext(sContextPath ? sContextPath : "/");
        if (!oNewContext) {
            oNewContext = null;
        }
        if (fnCallBack) {
            fnCallBack(oNewContext);
        }
        if (this.getProperty(sPath) === undefined) {
            this.read(sPath).catch((err) => {
                MessageBox.error("Failed to load data for path: " + sPath);
                Log.error("Auto-read failed", err);
            });
        }
        return oNewContext;
    };

    DataRepository.prototype.create = function (sPath, mParameters) {
        return this._sendRequest('POST', sPath, mParameters);
    }

    DataRepository.prototype.read = function (sPath, mParameters) {
        return this._sendRequest('GET', sPath, mParameters);
    }

    DataRepository.prototype.update = function (sPath, mParameters) {
        return this._sendRequest('PUT', sPath, mParameters);
    }

    DataRepository.prototype.delete = function (sPath, mParameters) {
        return this._sendRequest('DELETE', sPath, mParameters);
    }

    DataRepository.prototype._sendRequest = function (sMethod, sPath, mParameters = {}) {
        const aPendingRequests = _aPendingRequests[sMethod] || [];
        if (aPendingRequests.includes(sPath)) {
            return Promise.resolve();
        } else {
            _aPendingRequests[sMethod].push(sPath);
        }
        // add content type header for POST and PUT if does not exist
        if ((sMethod === 'POST' || sMethod === 'PUT') && (!mParameters.headers || !mParameters.headers['content-type'])) {
            mParameters.headers = mParameters.headers || {};
            mParameters.headers['content-type'] = 'application/json;';
        }
        const mHeaders = this._mergeHeaders(mParameters.headers);
        const sUrl = this._sServiceUrl + sPath;

        return fetch(sUrl, {
            method: sMethod,
            headers: mHeaders,
            body: mParameters.payload ? JSON.stringify(mParameters.payload) : undefined,
        })
            .then(async (oResponse) => {
                const oData = await oResponse.json().catch(() => ({}));
                // Remove from pending requests
                const index = _aPendingRequests[sMethod].indexOf(sPath);
                if (index > -1) {
                    _aPendingRequests[sMethod].splice(index, 1);
                }
                if (!oResponse.ok) {
                    logger.error(`Failed to ${sMethod} ${sUrl}: ${oResponse.statusText}`);
                    // the response is object and it needs to be stringified
                    throw new Error(JSON.stringify(oData) || `Failed to ${sMethod} ${sUrl}: ${oResponse.statusText}`);
                }

                // ✅ Update model with the real data
                this._updateModel(sMethod, oData, sPath);

                // ✅ Call success callback if provided
                if (typeof mParameters.success === "function") {
                    mParameters.success(oData, oResponse);
                }

                return oData;
            })
            .catch((err) => {
                logger.error(err.message);
                if (typeof mParameters.error === "function") {
                    mParameters.error(err);
                }
                throw err;
            });
    };


    DataRepository.prototype._mergeHeaders = function (mCustomHeaders) {
        const mHeaders = {};
        if (this._getAuthorizationHeader() && this._getAuthorizationHeader().getValue()) {
            mHeaders[this._getAuthorizationHeader().getKey()] = this._getAuthorizationHeader().getValue();
        }
        if (mCustomHeaders) {
            Object.keys(mCustomHeaders).forEach((sKey) => {
                mHeaders[sKey] = mCustomHeaders[sKey];
            });
        }
        return mHeaders;
    }

    DataRepository.prototype.setAuthorizationHeader = function (oHeader) {
        if (oHeader instanceof DataRepositoryHeader) {
            _authorizationHeader = oHeader;
        } else {
            throw new Error("Invalid header type");
        }
    }

    DataRepository.prototype._getAuthorizationHeader = function () {
        return _authorizationHeader;
    }

    DataRepository.prototype._updateModel = function (sMethod, oData, sPath) {
        // Set flag to indicate this is a backend update, not user change
        this._isBackendUpdate = true;

        // Use _parsePath helper to determine the root path consistently
        const oPathInfo = this._parsePath(sPath);
        let sRootPath = sPath;
        
        if (oPathInfo.isValid) {
            // For both item and collection paths, use the collection path
            sRootPath = oPathInfo.collectionPath;
        }
        
        const current = this.getProperty(sRootPath) || {};
        let updated = current;

        // Extract entity ID (assuming all entities have 'id')
        const sId = oData?.id;

        switch (sMethod) {
            case "GET":
                if (Array.isArray(oData)) {
                    // GET collection like /users - convert array to map and mark as fully loaded
                    updated = Object.fromEntries(oData.map(obj => [obj.id, obj]));
                    this._collectionStatus[sRootPath] = 'full';
                    logger.info("Collection fully loaded: " + sRootPath);
                } else {
                    // GET single item like /users/89458 - only update if collection not fully loaded
                    if (this._collectionStatus[sRootPath] !== 'full') {
                        // Ensure current is an object (convert array if needed)
                        if (Array.isArray(current)) {
                            updated = Object.fromEntries(current.map(obj => [obj.id, obj]));
                        }
                        updated[oPathInfo.itemId] = oData;
                        this._collectionStatus[sRootPath] = 'partial';
                        logger.info("Individual item loaded: " + sPath + " (collection status: partial)");
                    } else {
                        // Collection is fully loaded, just update the specific item
                        updated[oPathInfo.itemId] = oData;
                        logger.info("Individual item updated in fully loaded collection: " + sPath);
                    }
                }
                // Store original data for diff tracking (only for GET operations)
                this._storeOriginalData(sRootPath, updated);
                break;

            case "POST":
            case "PUT":
                // Add or update record by ID in collection
                if (sId) {

                    // Update the item in the collection
                    updated[sId] = oData;
                    
                    // Update original data since this is now persisted in backend
                    // For POST: sPath is collection path, construct item path
                    // For PUT: sPath is already item path, use directly
                    const sItemPath = sMethod === "POST" ? sRootPath + "/" + sId : sPath;
                    this._updateOriginalData(sItemPath, oData);
                    // Remove from pending changes since it's now saved
                    this._removeFromPendingChanges(sItemPath);
                }
                break;

            case "DELETE":
                const idMatch = sPath.match(/([^/]+)$/);
                const deleteId = idMatch ? idMatch[1] : null;
                if (deleteId && current[deleteId]) {
                    const { [deleteId]: _, ...rest } = current;
                    updated = rest;
                    // Update original data since deletion is persisted in backend
                    this._removeFromOriginalData(sRootPath, deleteId);
                    // Remove from pending changes since it's now saved
                    // For DELETE: sPath is already item path, use directly
                    this._removeFromPendingChanges(sPath);
                }
                break;
        }
        if (this.getProperty(sPath) == undefined) {
            var sPaths = sPath.split("/"),
                currentPath = "";
            sPaths.map((path) => {
                currentPath += path + "/";
                this.setProperty(currentPath, {});
            });
        }
        this.setProperty(sRootPath, updated);

        // Reset the backend update flag
        this._isBackendUpdate = false;
    };

    /**
     * Store original data from backend for diff tracking
     * @param {string} sPath - The path where data was loaded
     * @param {object} oData - The original data from backend
     * @private
     */
    DataRepository.prototype._storeOriginalData = function (sPath, oData) {
        if (this._originalData.getProperty(sPath) == undefined) {
            var sPaths = sPath.split("/"),
                currentPath = "";
            sPaths.map((path) => {
                currentPath += path + "/";
                this._originalData.setProperty(currentPath, {});
            });
        }
        this._originalData.setProperty(sPath, this._deepClone(oData));
        logger.info("Stored original data for path: " + sPath);
    };

    /**
     * Update original data when backend operations succeed
     * @param {string} sItemPath - The full item path (e.g., "/users/123")
     * @param {object} oData - The updated data from backend
     * @private
     */
    DataRepository.prototype._updateOriginalData = function (sItemPath, oData) {
        const oPathInfo = this._parsePath(sItemPath);
        
        if (oPathInfo.isValid && oPathInfo.pathType === "item") {
            const oUpdatedCollection = this._deepClone(oData);
            this._originalData.setProperty(sItemPath, oUpdatedCollection);
            logger.info("Updated original data for item: " + oPathInfo.fullItemPath);
        }
    };

    /**
     * Remove item from original data when deletion succeeds
     * @param {string} sCollectionPath - The collection path (e.g., "/users")
     * @param {string} sItemId - The item ID to remove
     * @private
     */
    DataRepository.prototype._removeFromOriginalData = function (sCollectionPath, sItemId) {
        const oOriginalCollection = this._originalData.getProperty(sCollectionPath) || {};
        if (oOriginalCollection[sItemId]) {
            const { [sItemId]: _, ...rest } = oOriginalCollection;
            this._originalData.setProperty(sCollectionPath, rest);
            logger.info("Removed from original data: " + sCollectionPath + "/" + sItemId);
        }
    };

    /**
     * Remove item from pending changes tracking when operations succeed
     * @param {string} sPath - The item path to remove from tracking (e.g., "/users/123")
     * @private
     */
    DataRepository.prototype._removeFromPendingChanges = function (sPath) {
        const oPathInfo = this._parsePath(sPath);
        
        if (oPathInfo.isValid && oPathInfo.pathType === "item") {
            if (this._userChanges[oPathInfo.collectionPath]) {
                this._userChanges[oPathInfo.collectionPath].delete(oPathInfo.itemId);
                // Clean up empty sets
                if (this._userChanges[oPathInfo.collectionPath].size === 0) {
                    delete this._userChanges[oPathInfo.collectionPath];
                }
                logger.info("Removed from pending changes: " + oPathInfo.fullItemPath);
            }
        }
    };

    /**
     * Handle property change events to automatically track pending changes
     * @param {sap.ui.base.Event} oEvent - The property change event
     * @private
     */
    DataRepository.prototype._onPropertyChange = function (oEvent) {
        // Skip if this is a backend update
        if (this._isBackendUpdate) {
            return;
        }

        const oContext = oEvent.getParameter("context");
        const sPropertyPath = oEvent.getParameter("path");
        const sPath = oContext ? oContext.getPath() + "/" + sPropertyPath : sPropertyPath;
        const oValue = oEvent.getParameter("value");
        const sReason = oEvent.getParameter("reason");

        // Track all changes except during initial context creation
        // Include binding changes as they represent user modifications
        if (sReason === ChangeReason.Context) {
            return; // Skip only context changes (initial binding setup)
        }

        // Use helper function to parse the path
        const oPathInfo = this._parsePath(sPath);
        if (oPathInfo.isValid && oPathInfo.pathType === "item") {
            // Check if we have original data for this collection
            if (this._originalData.getProperty(oPathInfo.collectionPath)) {
                // Track this as a pending change
                this._trackPendingChange(sPath, oValue, oPathInfo.collectionPath);
                logger.info("Tracked pending change at path: " + sPath + " (reason: " + sReason + ")");
            }
        }
    };

    /**
     * Parse a path and extract collection path and item ID information
     * @param {string} sPath - The path to parse (e.g., "/users", "/users/123", "/users/123/name")
     * @returns {object} Object containing parsed path information
     * @private
     */
    DataRepository.prototype._parsePath = function (sPath) {
        if (!sPath) {
            return {
                isValid: false,
                pathType: null,
                collectionPath: null,
                itemId: null,
                fullItemPath: null
            };
        }

        const aPathParts = sPath.split("/").filter(part => part !== "");
        
        if (aPathParts.length === 0) {
            return {
                isValid: false,
                pathType: null,
                collectionPath: null,
                itemId: null,
                fullItemPath: null
            };
        }

        const sCollectionPath = "/" + aPathParts[0];
        
        if (aPathParts.length === 1) {
            // Collection path like "/users"
            return {
                isValid: true,
                pathType: "collection",
                collectionPath: sCollectionPath,
                itemId: null,
                fullItemPath: null
            };
        } else if (aPathParts.length >= 2) {
            // Item path like "/users/123" or "/users/123/name"
            const sItemId = aPathParts[1];
            const sFullItemPath = sCollectionPath + "/" + sItemId;
            
            return {
                isValid: true,
                pathType: "item",
                collectionPath: sCollectionPath,
                itemId: sItemId,
                fullItemPath: sFullItemPath
            };
        }

        return {
            isValid: false,
            pathType: null,
            collectionPath: null,
            itemId: null,
            fullItemPath: null
        };
    };

    /**
     * Track a pending change
     * @param {string} sPath - The path where change occurred
     * @param {*} oValue - The new value
     * @param {string} sRootPath - The root collection path
     * @private
     */
    DataRepository.prototype._trackPendingChange = function (sPath, oValue, sRootPath) {
        if (!this._userChanges[sRootPath]) {
            this._userChanges[sRootPath] = new Set();
        }

        // Use the helper function to extract item ID
        const oPathInfo = this._parsePath(sPath);
        if (oPathInfo.isValid && oPathInfo.pathType === "item") {
            this._userChanges[sRootPath].add(oPathInfo.itemId);
        }
    };

    /**
     * Get differences between current data and original backend data
     * @param {string} sPath - Optional path to check specific data, if not provided checks all data
     * @returns {object} Object containing added, modified, deleted items
     * @public
     */
    DataRepository.prototype.getDifferences = function (sPath) {
        // Use getPendingChanges for efficiency and convert to getDifferences format
        const oPendingChanges = this.getPendingChanges(sPath);
        const oDifferences = {
            added: {},
            modified: {},
            deleted: {},
            unchanged: {}
        };

        // Convert getPendingChanges format to getDifferences format
        Object.keys(oPendingChanges).forEach((sCollectionPath) => {
            const oPathChanges = oPendingChanges[sCollectionPath];
            
            // Map created -> added
            if (Object.keys(oPathChanges.created).length > 0) {
                oDifferences.added[sCollectionPath] = oPathChanges.created;
            }
            
            // Map updated -> modified (maintain same structure)
            if (Object.keys(oPathChanges.updated).length > 0) {
                oDifferences.modified[sCollectionPath] = oPathChanges.updated;
            }
            
            // Map deleted -> deleted
            if (Object.keys(oPathChanges.deleted).length > 0) {
                oDifferences.deleted[sCollectionPath] = oPathChanges.deleted;
            }
        });

        // If no path specified, also include unchanged items for complete picture
        if (!sPath) {
            const aAllPaths = this._getAllOriginalDataPaths();
            aAllPaths.forEach((sCurrentPath) => {
                const oOriginal = this._originalData.getProperty(sCurrentPath) || {};
                const oCurrent = this.getProperty(sCurrentPath) || {};
                
                // Find unchanged items (not in any change tracking)
                Object.keys(oCurrent).forEach((sKey) => {
                    const bIsChanged = this._userChanges[sCurrentPath] && this._userChanges[sCurrentPath].has(sKey);
                    if (!bIsChanged && oOriginal[sKey] && this._deepEqual(oOriginal[sKey], oCurrent[sKey])) {
                        if (!oDifferences.unchanged[sCurrentPath]) {
                            oDifferences.unchanged[sCurrentPath] = {};
                        }
                        oDifferences.unchanged[sCurrentPath][sKey] = oCurrent[sKey];
                    }
                });
            });
        }

        const aCheckedPaths = sPath ? [sPath] : Object.keys(oDifferences.added).concat(Object.keys(oDifferences.modified), Object.keys(oDifferences.deleted), Object.keys(oDifferences.unchanged));
        logger.info("Generated differences for paths: " + [...new Set(aCheckedPaths)].join(", "));
        return oDifferences;
    };

    /**
     * Get field-level changes between two objects
     * @param {object} oOriginal - Original object
     * @param {object} oCurrent - Current object
     * @returns {object} Object containing field-level changes
     * @private
     */
    DataRepository.prototype._getFieldLevelChanges = function (oOriginal, oCurrent) {
        const oChanges = {};
        const aAllFields = new Set([...Object.keys(oOriginal || {}), ...Object.keys(oCurrent || {})]);

        aAllFields.forEach((sField) => {
            const originalValue = oOriginal?.[sField];
            const currentValue = oCurrent?.[sField];

            if (!this._deepEqual(originalValue, currentValue)) {
                oChanges[sField] = {
                    from: originalValue,
                    to: currentValue
                };
            }
        });

        return oChanges;
    };

    /**
     * Get all paths that have original data stored
     * @returns {Array} Array of paths with original data
     * @private
     */
    DataRepository.prototype._getAllOriginalDataPaths = function () {
        const oData = this._originalData.getData();
        return Object.keys(oData).map(key => "/" + key);
    };

    /**
     * Get original data from backend
     * @param {string} sPath - Optional path to get specific original data
     * @returns {object} Original data from backend
     * @public
     */
    DataRepository.prototype.getOriginalData = function (sPath) {
        if (sPath) {
            return this._deepClone(this._originalData.getProperty(sPath));
        }
        return this._deepClone(this._originalData.getData());
    };

    /**
     * Reset pending changes tracking and restore original data
     * @param {string} sPath - Optional path to reset specific changes (can be collection or item path), if not provided resets all
     * @public
     */
    DataRepository.prototype.resetChanges = function (sPath) {
        // Set flag to prevent tracking these as user changes
        this._isBackendUpdate = true;
        
        if (sPath) {
            const oPathInfo = this._parsePath(sPath);
            
            if (!oPathInfo.isValid) {
                this._isBackendUpdate = false;
                return;
            }
            
            if (oPathInfo.pathType === "collection") {
                // Collection path like "/users" - reset entire collection
                if (this._userChanges[oPathInfo.collectionPath]) {
                    // Get the IDs that were changed
                    const aChangedIds = Array.from(this._userChanges[oPathInfo.collectionPath]);
                    
                    // Restore each changed item to its original state
                    aChangedIds.forEach((sItemId) => {
                        const sItemPath = oPathInfo.collectionPath + "/" + sItemId;
                        const oOriginalItem = this._originalData.getProperty(sItemPath);
                        
                        if (oOriginalItem) {
                            // Restore to original data
                            this.setProperty(sItemPath, this._deepClone(oOriginalItem));
                        } else {
                            // Item was added, so remove it
                            this.setProperty(sItemPath, undefined);
                        }
                    });
                    
                    // Clear pending changes for this collection
                    delete this._userChanges[oPathInfo.collectionPath];
                    logger.info("Reset pending changes and restored original data for collection: " + oPathInfo.collectionPath);
                }
            } else if (oPathInfo.pathType === "item") {
                // Item path like "/users/125625" - reset specific item
                if (this._userChanges[oPathInfo.collectionPath] && this._userChanges[oPathInfo.collectionPath].has(oPathInfo.itemId)) {
                    const oOriginalItem = this._originalData.getProperty(oPathInfo.fullItemPath);
                    
                    if (oOriginalItem) {
                        // Restore to original data
                        this.setProperty(oPathInfo.fullItemPath, this._deepClone(oOriginalItem));
                    } else {
                        // Item was added, so remove it
                        this.setProperty(oPathInfo.fullItemPath, undefined);
                    }
                    
                    // Remove this specific item from pending changes
                    this._userChanges[oPathInfo.collectionPath].delete(oPathInfo.itemId);
                    
                    // Clean up empty sets
                    if (this._userChanges[oPathInfo.collectionPath].size === 0) {
                        delete this._userChanges[oPathInfo.collectionPath];
                    }
                    
                    logger.info("Reset pending changes and restored original data for item: " + oPathInfo.fullItemPath);
                }
            }
        } else {
            // Reset all changes
            Object.keys(this._userChanges).forEach((sCollectionPath) => {
                const aChangedIds = Array.from(this._userChanges[sCollectionPath]);
                
                // Restore each changed item to its original state
                aChangedIds.forEach((sItemId) => {
                    const sItemPath = sCollectionPath + "/" + sItemId;
                    const oOriginalItem = this._originalData.getProperty(sItemPath);
                    
                    if (oOriginalItem) {
                        // Restore to original data
                        this.setProperty(sItemPath, this._deepClone(oOriginalItem));
                    } else {
                        // Item was added, so remove it
                        this.setProperty(sItemPath, undefined);
                    }
                });
            });
            
            // Clear all pending changes
            this._userChanges = {};
            logger.info("Reset all pending changes and restored all original data");
        }
        
        // Reset the backend update flag
        this._isBackendUpdate = false;
    };

    /**
     * Check if there are any pending changes (similar to ODataModel.hasPendingChanges)
     * @param {string} sPath - Optional path to check specific changes (can be collection or item path)
     * @returns {boolean} True if there are pending changes
     * @public
     */
    DataRepository.prototype.hasPendingChanges = function (sPath) {
        if (sPath) {
            const oPathInfo = this._parsePath(sPath);
            
            if (!oPathInfo.isValid) {
                return false;
            }
            
            if (oPathInfo.pathType === "collection") {
                // Collection path like "/users"
                return !!(this._userChanges[oPathInfo.collectionPath] && this._userChanges[oPathInfo.collectionPath].size > 0);
            } else if (oPathInfo.pathType === "item") {
                // Item path like "/users/125625"
                return !!(this._userChanges[oPathInfo.collectionPath] && 
                         this._userChanges[oPathInfo.collectionPath].has(oPathInfo.itemId));
            }
            
            return false;
        }
        
        // Check all collections for any pending changes
        return Object.keys(this._userChanges).some(key =>
            this._userChanges[key] && this._userChanges[key].size > 0
        );
    };

    /**
     * Get pending changes (similar to ODataModel.getPendingChanges)
     * @param {string} sPath - Optional path to get pending changes for specific collection or item
     * @returns {object} Object containing pending changes grouped by path and operation type
     * @public
     */
    DataRepository.prototype.getPendingChanges = function (sPath) {
        let aPathsToCheck;
        let sTargetItemId = null;
        
        if (sPath) {
            const oPathInfo = this._parsePath(sPath);
            
            if (!oPathInfo.isValid) {
                return {};
            }
            
            if (oPathInfo.pathType === "collection") {
                // Collection path like "/users"
                aPathsToCheck = [oPathInfo.collectionPath];
            } else if (oPathInfo.pathType === "item") {
                // Item path like "/users/125625" - get the collection path and target item
                aPathsToCheck = [oPathInfo.collectionPath];
                sTargetItemId = oPathInfo.itemId;
            }
        } else {
            // Get all collections with pending changes
            aPathsToCheck = Object.keys(this._userChanges);
        }
        
        const oPendingChanges = {};

        aPathsToCheck.forEach((sCollectionPath) => {
            if (!this._userChanges[sCollectionPath] || this._userChanges[sCollectionPath].size === 0) {
                return;
            }

            const aModifiedIds = Array.from(this._userChanges[sCollectionPath]);
            const oPathChanges = {
                created: {},
                updated: {},
                deleted: {}
            };

            // If a specific item was targeted, filter to only that item
            const aIdsToProcess = sTargetItemId ? 
                aModifiedIds.filter(id => id === sTargetItemId) : 
                aModifiedIds;

            aIdsToProcess.forEach((sItemId) => {
                const sItemPath = sCollectionPath + "/" + sItemId;
                const oCurrentData = this.getProperty(sItemPath);
                const oOriginalData = this._originalData.getProperty(sItemPath);

                if (!oOriginalData && oCurrentData) {
                    // New item
                    oPathChanges.created[sItemId] = oCurrentData;
                } else if (oOriginalData && !oCurrentData) {
                    // Deleted item
                    oPathChanges.deleted[sItemId] = oOriginalData;
                } else if (oOriginalData && oCurrentData) {
                    // Modified item
                    oPathChanges.updated[sItemId] = {
                        original: oOriginalData,
                        current: oCurrentData,
                        changes: this._getFieldLevelChanges(oOriginalData, oCurrentData)
                    };
                }
            });

            // Only add to result if there are actual changes
            if (Object.keys(oPathChanges.created).length > 0 ||
                Object.keys(oPathChanges.updated).length > 0 ||
                Object.keys(oPathChanges.deleted).length > 0) {
                oPendingChanges[sCollectionPath] = oPathChanges;
            }
        });

        return oPendingChanges;
    };

    /**
     * Get differences for a specific item
     * @param {string} sItemPath - The path to the specific item (e.g., "/users/123")
     * @returns {object|null} Object containing original, current, and changes for the item
     * @public
     */
    DataRepository.prototype.getItemDifference = function (sItemPath) {
        const oOriginal = this._originalData.getProperty(sItemPath);
        const oCurrent = this.getProperty(sItemPath);

        if (!oOriginal || !oCurrent) {
            return null;
        }

        if (this._deepEqual(oOriginal, oCurrent)) {
            return {
                status: "unchanged",
                original: oOriginal,
                current: oCurrent
            };
        }

        return {
            status: "modified",
            original: oOriginal,
            current: oCurrent,
            changes: this._getFieldLevelChanges(oOriginal, oCurrent)
        };
    };

    /**
     * Check if a specific item has been modified
     * @param {string} sItemPath - The path to the specific item (e.g., "/users/123")
     * @returns {boolean} True if the item has been modified
     * @public
     */
    DataRepository.prototype.isItemModified = function (sItemPath) {
        const oOriginal = this._originalData.getProperty(sItemPath);
        const oCurrent = this.getProperty(sItemPath);

        if (!oOriginal) {
            return !!oCurrent; // Item was added
        }

        if (!oCurrent) {
            return true; // Item was deleted
        }

        return !this._deepEqual(oOriginal, oCurrent);
    };

    /**
     * Submit all pending changes to the backend (similar to ODataModel.submitChanges)
     * @param {object} mParameters - Optional parameters object
     * @param {string} mParameters.groupId - Optional group ID to submit specific changes
     * @param {function} mParameters.success - Success callback function
     * @param {function} mParameters.error - Error callback function
     * @returns {Promise} Promise that resolves when all changes are submitted
     * @public
     */
    DataRepository.prototype.submitChanges = function (mParameters = {}) {
        const aPromises = [];
        const sGroupId = mParameters.groupId;
        const aPathsToSubmit = sGroupId ? [sGroupId] : Object.keys(this._userChanges);

        aPathsToSubmit.forEach((sPath) => {
            if (!this._userChanges[sPath] || this._userChanges[sPath].size === 0) {
                return;
            }

            const aModifiedIds = Array.from(this._userChanges[sPath]);

            aModifiedIds.forEach((sItemId) => {
                const sItemPath = sPath + "/" + sItemId;
                const oCurrentData = this.getProperty(sItemPath);
                const oOriginalData = this._originalData.getProperty(sItemPath);

                if (!oOriginalData && oCurrentData) {
                    // New item - POST
                    aPromises.push(this.create(sPath, { payload: oCurrentData }));
                } else if (oOriginalData && !oCurrentData) {
                    // Deleted item - DELETE
                    aPromises.push(this.delete(sItemPath));
                } else if (oOriginalData && oCurrentData) {
                    // Modified item - PUT
                    aPromises.push(this.update(sItemPath, { payload: oCurrentData }));
                }
            });
        });

        return Promise.all(aPromises).then((aResults) => {
            logger.info("Successfully submitted all pending changes");

            // Call success callback if provided
            if (typeof mParameters.success === "function") {
                mParameters.success({
                    results: aResults,
                    __changeResponses: aResults.map((result, index) => ({
                        statusCode: "200",
                        data: result
                    }))
                });
            }

            return {
                results: aResults,
                __changeResponses: aResults.map((result, index) => ({
                    statusCode: "200",
                    data: result
                }))
            };
        }).catch((oError) => {
            logger.error("Failed to submit some pending changes", oError);

            // Call error callback if provided
            if (typeof mParameters.error === "function") {
                mParameters.error(oError);
            }

            throw oError;
        });
    };

    /**
     * Check if a collection is fully loaded
     * @param {string} sCollectionPath - The collection path (e.g., "/users")
     * @returns {boolean} True if the collection was loaded as a full collection (not individual items)
     * @public
     */
    DataRepository.prototype.isCollectionFullyLoaded = function (sCollectionPath) {
        const oPathInfo = this._parsePath(sCollectionPath);
        const sPath = oPathInfo.isValid ? oPathInfo.collectionPath : sCollectionPath;
        return this._collectionStatus[sPath] === 'full';
    };

    /**
     * Refresh/reload a collection to ensure it's fully loaded
     * @param {string} sCollectionPath - The collection path (e.g., "/users")
     * @param {object} mParameters - Optional parameters for the request
     * @returns {Promise} Promise that resolves when the collection is refreshed
     * @public
     */
    DataRepository.prototype.refreshCollection = function (sCollectionPath, mParameters = {}) {
        const oPathInfo = this._parsePath(sCollectionPath);
        const sPath = oPathInfo.isValid ? oPathInfo.collectionPath : sCollectionPath;
        
        // Mark as not fully loaded to allow refresh
        delete this._collectionStatus[sPath];
        
        logger.info("Refreshing collection: " + sPath);
        return this.read(sPath, mParameters);
    };

    /**
     * Deep clone an object
     * @param {object} obj - Object to clone
     * @returns {object} Cloned object
     * @private
     */
    DataRepository.prototype._deepClone = function (obj) {
        if (obj === null || typeof obj !== "object") {
            return obj;
        }
        if (obj instanceof Date) {
            return new Date(obj.getTime());
        }
        if (obj instanceof Array) {
            return obj.map(item => this._deepClone(item));
        }
        if (typeof obj === "object") {
            const cloned = {};
            Object.keys(obj).forEach(key => {
                cloned[key] = this._deepClone(obj[key]);
            });
            return cloned;
        }
    };

    /**
     * Deep equality check
     * @param {*} a - First value
     * @param {*} b - Second value
     * @returns {boolean} True if values are deeply equal
     * @private
     */
    DataRepository.prototype._deepEqual = function (a, b) {
        if (a === b) return true;
        if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
        if (!a || !b || (typeof a !== "object" && typeof b !== "object")) return a === b;
        if (a === null || a === undefined || b === null || b === undefined) return false;
        if (a.prototype !== b.prototype) return false;

        let keys = Object.keys(a);
        if (keys.length !== Object.keys(b).length) return false;

        return keys.every(k => this._deepEqual(a[k], b[k]));
    };

    return DataRepository;

});