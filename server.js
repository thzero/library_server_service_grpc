import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';

import * as grpc from '@grpc/grpc-js';

import Service from '@thzero/library_server/service/index.js';

const bearer = 'bearer ';

const hash = (value) => crypto.createHash('sha256').update(value).digest();

const pem = (value) => Buffer.from(String(value).trimStart().startsWith('-----BEGIN') ? value : fs.readFileSync(value, 'utf8'));

class BaseServerGrpcService extends Service {
	constructor() {
		super();

		this._configGrpc = null;
		this._authKeys = null;

		this._grpc = null;
	}

	async init(injector) {
		await super.init(injector);

		try {
			this._configGrpc = this._config.get(`grpc`);

			this._grpc = new grpc.Server();
			await this._initServices(this._grpc);
			await this._start();
		}
		catch (err) {
			this._logger.error('BaseServerGrpcService', 'init', null, err);
		}
	}

	_authenticate(call) {
		const correlationId = this._correlationId(call);

		const meta = call.metadata.get('authorization');
		const authorization = (meta && (meta.length > 0)) ? meta[0] : null;

		if (!this._authenticateValidate(correlationId, authorization, call)) {
			this._logger.warn('BaseServerGrpcService', '_authenticate', 'Unauthenticated.', null, correlationId);
			const err = new Error('Unauthenticated.');
			err.code = grpc.status.UNAUTHENTICATED;
			throw err;
		}

		return correlationId;
	}

	_authenticateValidate(correlationId, authorization, call) {
		const auth = this._configGrpc ? this._configGrpc.auth : null;
		if (auth && (auth.required === false))
			return true;

		const keys = this._authenticateKeys(auth);
		if (keys.length === 0)
			return false;

		if (!String.isString(authorization))
			return false;

		let value = authorization.trim();
		if (value.toLowerCase().startsWith(bearer))
			value = value.substring(bearer.length).trim();
		if (String.isNullOrEmpty(value))
			return false;

		const digest = hash(value);
		let valid = false;
		for (const key of keys)
			valid = crypto.timingSafeEqual(digest, key) || valid;
		return valid;
	}

	_authenticateKeys(auth) {
		if (this._authKeys)
			return this._authKeys;

		const configured = auth ? auth.apiKey : null;
		const list = Array.isArray(configured) ? configured : [ configured ];
		this._authKeys = list.filter(key => String.isString(key) && !String.isNullOrEmpty(key.trim())).map(key => hash(key.trim()));
		return this._authKeys;
	}

	_correlationId(call) {
		this._enforceNotNull('BaseServerGrpcService', '_correlationId', call, 'call');

		const meta = call.metadata.get('correlationId');
		return (meta && (meta.length > 0)) ? meta[0] : null;
	}

	_handleError(correlationId, err, callback) {
		this._enforceNotNull('BaseServerGrpcService', '_handleError', callback, 'callback', correlationId);

		if (!err)
			return;

		if (!Number.isInteger(err.code)) {
			this._logger.exception('BaseServerGrpcService', '_handleError', err, correlationId);
			callback({ code: grpc.status.INTERNAL, message: 'Internal error.' }, null);
			return;
		}

		let message = '';
		if (err.name)
			message += err.name + ' ';
		if (err.message)
			message += err.message;
		message = message.trim();

		callback({ code: err.code, message: message }, null);
	}

	async _initServices(grpc) {
	}

	async _start(correlationId) {
		this._enforceNotNull('BaseServerGrpcService', '_start', this._configGrpc, 'config.grpc', correlationId);
		this._enforceNotNull('BaseServerGrpcService', '_start', this._configGrpc.port, 'config.grpc.port', correlationId);

		return await new Promise((resolve, reject) => {
			const address = (this._configGrpc.host ? this._configGrpc.host : '0.0.0.0') + ':' + this._configGrpc.port;
			this._grpc.bindAsync(address, this._serverCredentials(correlationId), (err, port) => {
				if (err) {
					reject(this._error('BaseServerGrpcService', '_start', null, err, null, null, correlationId));
					return;
				}

				this._logger.info2(`GRPC: starting server on port '${this._configGrpc.port}'...`, null, correlationId);
				this._grpc.start();

				resolve(this._success(correlationId));
			});
		});
	}

	_serverCredentials(correlationId) {
		const tls = this._configGrpc.tls;
		const secure = this._configGrpc.secure !== false;
		if (tls && !secure)
			throw Error('config.grpc.tls is set but config.grpc.secure is false; remove one.');

		if (tls) {
			this._enforceNotEmpty('BaseServerGrpcService', '_serverCredentials', tls.key, 'config.grpc.tls.key', correlationId);
			this._enforceNotEmpty('BaseServerGrpcService', '_serverCredentials', tls.cert, 'config.grpc.tls.cert', correlationId);

			const ca = tls.ca ? pem(tls.ca) : null;
			return grpc.ServerCredentials.createSsl(ca, [ { private_key: pem(tls.key), cert_chain: pem(tls.cert) } ], ca ? (tls.clientCertificateRequired === true) : false);
		}

		if (!secure)
			return grpc.ServerCredentials.createInsecure();

		throw Error('config.grpc.tls is required; set config.grpc.secure to false to run without TLS.');
	}
}

export default BaseServerGrpcService;
