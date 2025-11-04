

sap.ui.define(["sap/ui/model/json/JSONModel", "sap/base/Log", "./DataRepositoryHeader", "sap/m/MessageBox"], function (JSONModel, Log, DataRepositoryHeader, MessageBox) {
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
            ],
        },
        constructor: function (sSettings) {
            // remove the last / from serviceUrl if exists
            this._sServiceUrl = sSettings?.serviceUrl?.replace(/\/$/, "");
            logger.info("Data Repository instance created");
            JSONModel.apply(this);
            this._loadedPaths = new Set(); // Track which paths were auto-loaded
        },
        bindList: function (sPath, oContext) {
            if (!this._loadedPaths.has(sPath)) {
                this._loadedPaths.add(sPath);
                this.read(sPath).catch((err) => { Log.error("Auto-read failed", err) });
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
        let sRootPath = sPath;
        if ((sMethod === "POST" || sMethod === "DELETE") && /\d+$/.test(sPath)) {
            // Remove the id from the end of the path to get the collection path
            sRootPath = sPath.replace(/\/[^/]+$/, "");
        }
        const current = this.getProperty(sRootPath) || {};
        let updated = current;

        // Extract entity ID (assuming all entities have 'id')
        const sId = oData?.id;

        switch (sMethod) {
            case "GET":
                // Replace with new data (convert array to map)
                updated = Array.isArray(oData)
                    ? Object.fromEntries(oData.map(obj => [obj.id, obj]))
                    : oData;
                break;

            case "POST":
            case "PUT":
                // Add or update record by ID
                if (sId) {
                    updated = { ...current, [sId]: oData };
                }
                break;

            case "DELETE":
                const idMatch = sPath.match(/([^/]+)$/);
                const deleteId = idMatch ? idMatch[1] : null;
                if (deleteId && current[deleteId]) {
                    const { [deleteId]: _, ...rest } = current;
                    updated = rest;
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
    };
    return DataRepository;

});