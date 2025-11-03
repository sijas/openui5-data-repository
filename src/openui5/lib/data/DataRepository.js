

sap.ui.define(["sap/ui/model/json/JSONModel", "sap/base/Log", "./DataRepositoryHeader"], function (JSONModel, Log, DataRepositoryHeader) {
    'use strict';

    const logger = Log.getLogger("openui5.lib.data.DataRepository");
    let authorizationHeader;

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
            this._sServiceUrl = sSettings?.serviceUrl;
            logger.info("Data Repository instance created");
            JSONModel.apply(this);
            this._loadedPaths = new Set(); // Track which paths were auto-loaded
        },
        bindList: function (sPath, oContext) {
            if (!this._loadedPaths.has(sPath)) {
                this._loadedPaths.add(sPath);
                this.read(sPath).catch((err) => Log.error("Auto-read failed", err));
            }
            return JSONModel.prototype.bindList.apply(this, arguments);
        },
        bindProperty: function (sPath, oContext, mParameters) {
            // if (!this._loadedPaths.has(sPath) && !sPath.includes("/")) {
            //     this._loadedPaths.add(sPath);
            //     this.read(sPath).catch((err) => Log.error("Auto-read failed", err));
            // }
            return JSONModel.prototype.bindProperty.apply(this, arguments);
        },
        bindElement: function (sPath, mParameters) {
            const sResolvedPath = this.resolve(sPath) || sPath;

            if (!this._loadedPaths.has(sResolvedPath)) {
                this._loadedPaths.add(sResolvedPath);

                this.read(sResolvedPath)
                    .then(() => Log.info(`Auto-read successful for ${sResolvedPath}`))
                    .catch((err) => Log.error(`Auto-read failed for ${sResolvedPath}`, err));
            }

            // Continue with the normal JSONModel binding behavior
            return JSONModel.prototype.bindElement.apply(this, arguments);
        }
    });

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
        const mHeaders = this._mergeHeaders(mParameters.headers);
        const sUrl = this._sServiceUrl + sPath;

        return fetch(sUrl, {
            method: sMethod,
            headers: mHeaders,
            body: mParameters.body ? JSON.stringify(mParameters.body) : undefined,
        })
            .then(async (oResponse) => {
                const oData = await oResponse.json().catch(() => ({}));

                if (!oResponse.ok) {
                    logger.error(`Failed to ${sMethod} ${sUrl}: ${oResponse.statusText}`);
                    throw new Error(oData.message || `Failed to ${sMethod} ${sUrl}: ${oResponse.statusText}`);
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
            mHeaders[this._getAuthorizationHeader().getKey()] = this.getAuthorizationHeader().getValue();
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
            authorizationHeader = oHeader;
        } else {
            throw new Error("Invalid header type");
        }
    }

    DataRepository.prototype._getAuthorizationHeader = function () {
        return authorizationHeader;
    }

    DataRepository.prototype._updateModel = function (sMethod, oData, sPath) {
        const current = this.getProperty(sPath) || {};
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
                if (sId && current[sId]) {
                    const { [sId]: _, ...rest } = current;
                    updated = rest;
                }
                break;
        }

        this.setProperty(sPath, updated);
    };
    return DataRepository;

});