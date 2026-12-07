export const es = {
	commands: {
		syncNow: 'Sincronizar ahora',
		connect: 'Conectar a OneDrive',
		disconnect: 'Desconectar de OneDrive',
		forceFullSync: 'Forzar sincronización completa (reconstruir el estado de sincronización)',
		reconcileFromCloud: 'Reconciliar desde la nube (recuperación basada en la nube)',
		reconcileToCloud: 'Force upload local to cloud (overwrite everything on OneDrive)',
		showConflicts: 'Mostrar conflictos de sincronización',
		devCreateTestConflict: 'DEV: Crear conflicto de prueba (para probar la interfaz de conflictos)',
	},
	ribbon: {
		syncNow: 'OneDrive: Sincronizar ahora',
	},
	progress: {
		files: '{{completed}}/{{total}} archivos',
		syncing: 'Sincronizando',
		reconciling: 'Reconciliando',
		starting: 'iniciando...',
		fetchingRemoteChanges: 'obteniendo cambios remotos...',
		planning: 'planificando...',
		listingCloud: 'listando nube...',
		advancingDeltaCursor: 'avanzando cursor delta...',
		notice: '{{label}}: {{progress}}',
		noticeWithEllipsis: '{{label}}: {{progress}}...',
	},
	statusBar: {
		syncingWithProgress: 'Sincronizando: {{progress}}',
		syncing: 'Sincronizando...',
		syncError: 'Error de sincronización',
		notConnected: 'No conectado',
		conflict: '{{count}} conflicto',
		conflicts: '{{count}} conflictos',
		notSyncedYet: 'Sin sincronizar aún',
		syncedJustNow: 'Sincronizado ahora',
		syncedMinutesAgo: 'Sincronizado hace {{minutes}}m',
		syncedHoursAgo: 'Sincronizado hace {{hours}}h',
		syncedDaysAgo: 'Sincronizado hace {{days}}d',
		tooltipLastSynced: 'OneDrive: Última sincronización a las {{time}}',
		tooltipReady: 'OneDrive: Listo para sincronizar',
		tooltipSyncing: 'OneDrive: Sincronizando archivos...',
		tooltipError:
			'OneDrive: Error de sincronización. Si el registro está activado, consulta la carpeta {{folder}} de tu bóveda.',
		tooltipDisconnected: 'OneDrive: No conectado. Conectar en ajustes.',
		tooltipDefault: 'OneDrive',
	},
	mobileProgress: {
		withProgress: 'Sincronización OneDrive: {{progress}}',
		inProgress: 'Sincronización OneDrive en progreso...',
	},
	notices: {
		common: {
			unknownError: 'Error desconocido',
		},
		auth: {
			expired: 'Autenticación de OneDrive expirada. Por favor reconecta.',
			clientInitFailed: 'Error al inicializar el cliente de OneDrive. Por favor reconecta.',
			connectSuccess: 'Conectado exitosamente a OneDrive',
			connectFailed: 'Error al conectar a OneDrive: {{message}}',
			disconnectSuccess: 'Desconectado de OneDrive',
			customClientIdRequired:
				'Las cuentas de trabajo o escuela requieren un ID de cliente personalizado. Consulta la documentación de configuración para registrar tu propia aplicación.',
			tenantIdRequired: 'Se requiere un ID de inquilino para el tipo de cuenta de inquilino.',
			reconnectRequiredIdentityChanged:
				'La configuración de la cuenta cambió. Por favor, vuelve a conectarte a OneDrive.',
			accessModeSwitchedToFullAccess:
				'El modo de carpeta de la app no está disponible para cuentas de trabajo o escuela. El modo de acceso cambió a Acceso completo.',
			deviceCodeRequestFailed: 'No se pudo solicitar el código de dispositivo: {{message}}',
			deviceCodeAuthenticationFailed: 'Error de autenticación: {{message}}',
			authorizationDeclined: 'El usuario rechazó la autorización',
			deviceCodeExpired: 'El código de dispositivo ha caducado. Inténtalo de nuevo.',
			deviceCodeNetworkErrors:
				'Se produjeron varios errores de red durante la autenticación. Comprueba tu conexión e inténtalo de nuevo.',
			deviceCodeCancelled: 'Autenticación cancelada',
			entra: {
				conditionalAccessBlocked:
					'La política de tu organización bloquea este método de inicio de sesión. Contacta a tu administrador o prueba con otro dispositivo.',
				appNotAuthorized:
					'Esta aplicación aún no está aprobada en tu organización. Pide a un administrador que apruebe el registro de la aplicación.',
				accountTypeMismatch:
					'La cuenta con la que iniciaste sesión no coincide con el tipo de cuenta configurado. Verifica el tipo de cuenta en la configuración.',
			},
		},
		sync: {
			stateCleared: 'Estado de sincronización limpiado. Ejecutando sincronización completa...',
			notConnected: 'No conectado a OneDrive. Por favor conecta en ajustes.',
			selectFolderFirst: 'Por favor selecciona una carpeta de sincronización en ajustes primero.',
			engineNotInitialized: 'Motor de sincronización no inicializado. Por favor reconecta.',
			initializing:
				'La sincronización aún se está inicializando. Inténtalo de nuevo en un momento.',
			alreadyInProgress: 'Sincronización ya en progreso',
			resolveConflictsBeforeAccessModeChange:
				'Resuelve los conflictos de sincronización pendientes antes de cambiar el modo de acceso.',
			failed: 'Sincronización fallida: {{message}}',
			folderSet: 'Carpeta de sincronización establecida en: {{path}}',
			folderSetShared: 'Carpeta de sincronización establecida en: {{path}} (compartida)',
			reset:
				'Sincronización reiniciada. Cursores delta, estados de archivos y última sincronización limpiados. La próxima sincronización leerá de nuevo desde OneDrive y reconciliará los archivos locales.',
			disabledAfterLargeDelete:
				'Sincronización OneDrive: deshabilitada. Investiga las eliminaciones, luego vuelve a habilitar el plugin.',
			cancelledAfterLargeDelete:
				'Sincronización OneDrive: cancelada. Las eliminaciones pendientes no fueron aplicadas.',
			noFilesToSync:
				'Sincronización OneDrive: No hay archivos para sincronizar. Edita o crea archivos primero.',
			deviceTypeSyncHint:
				'Consejo: "Sincronizar ajustes de la aplicación" y "Sincronizar plugins" están desactivados de forma predeterminada. Actívalos solo entre tipos de dispositivo similares (escritorio↔escritorio o móvil↔móvil), o puede haber conflictos de atajos/diseño/plugins.',
			file: 'archivo',
			files: 'archivos',
			conflict: 'conflicto',
			conflicts: 'conflictos',
			conflictsNeedResolution:
				'Sincronización OneDrive: {{syncedCount}} {{fileLabel}} sincronizados, {{conflictCount}} {{conflictLabel}} necesitan resolución',
			completedWithDeferred:
				'OneDrive sync: {{syncedCount}} {{fileLabel}} synced; {{retryCount}} {{retryLabel}} will retry automatically ({{lockedCount}} locked/deferred)',
			folderChangesFailed:
				'Sincronización OneDrive: no se pudieron aplicar {{count}} cambio(s) de carpeta en OneDrive. Activa el registro de depuración para ver los detalles.',
			engineFailed: 'Sincronización OneDrive fallida: {{message}}',
		},
		reconcile: {
			notConnected: 'Reconciliar desde la nube: no conectado a OneDrive.',
			selectFolderFirst:
				'Reconciliar desde la nube: selecciona una carpeta de sincronización en ajustes primero.',
			engineNotInitialized: 'Reconciliar desde la nube: motor de sincronización no inicializado.',
			alreadyInProgress: 'Reconciliar desde la nube: una sincronización ya está en progreso.',
			listing: 'Reconciliar desde la nube: listando OneDrive...',
			cancelled: 'Reconciliación desde la nube cancelada.',
			alreadyInSync: 'Reconciliar desde la nube: ya está sincronizado.',
			complete:
				'Reconciliación desde la nube completa: {{downloaded}} descargados, {{deleted}} eliminados, {{refreshed}} actualizados.',
			failed: 'Reconciliación desde la nube fallida: {{message}}',
		},
		reconcileToCloud: {
			notConnected: 'Force upload local: not connected to OneDrive.',
			selectFolderFirst: 'Force upload local: select a sync folder in settings first.',
			engineNotInitialized: 'Force upload local: sync engine not initialized.',
			alreadyInProgress: 'Force upload local: a sync is already in progress.',
			listing: 'Force upload local: listing OneDrive...',
			cancelled: 'Force upload local cancelled.',
			alreadyInSync: 'Force upload local: already in sync.',
			complete:
				'Force upload local complete: {{uploaded}} uploaded, {{deleted}} deleted, {{refreshed}} refreshed.',
			failed: 'Force upload local failed: {{message}}',
		},
		dev: {
			noFileFound: 'OneDrive DEV: No se encontró archivo para crear un conflicto de prueba',
			createdTestConflict: 'OneDrive DEV: Conflicto de prueba creado para "{{path}}"',
		},
	},
	folderBrowser: {
		title: 'Seleccionar carpeta de OneDrive',
		selectCurrent: 'Seleccionar "/{{path}}"',
		selectRoot: 'Seleccionar todo {{label}} (raíz)',
		useThisFolder: 'Usar esta carpeta',
		loading: 'Cargando carpetas...',
		noSubfolders: 'Sin subcarpetas',
		shared: 'compartida',
		item: '{{count}} elemento',
		items: '{{count}} elementos',
		loadError: 'Error al cargar carpetas: {{message}}',
		unknownError: 'Error desconocido',
	},
	rootFolderWarning: {
		title: '¿Sincronizar todo tu OneDrive?',
		body: 'Seleccionaste la raíz de OneDrive. Cada archivo de tu unidad se sincronizará en esta bóveda, y los archivos eliminados en un lugar se eliminarán en el otro.',
		hint: 'Normalmente esto no es lo que se desea. Considera seleccionar una subcarpeta dedicada.',
		cancel: 'Cancelar',
		confirm: 'Sincronizar toda la unidad',
	},
	authModal: {
		title: 'Conectar a OneDrive',
		instructions: 'Para conectar tu cuenta de OneDrive, sigue estos pasos:',
		openLinkStep: 'Abre este enlace en tu navegador: {{verificationUri}}',
		enterCodePrefix: 'Ingresa este código: ',
		signInStep: 'Inicia sesión con tu cuenta de Microsoft',
		grantPermissionsStep: 'Otorga permisos cuando se te solicite',
		returnStep: 'Regresa aquí y haz clic en "He completado la autenticación"',
		verificationUrl: 'URL de verificación',
		copyUrl: 'Copiar URL',
		copied: '¡Copiado!',
		userCode: 'Código de usuario',
		copyCode: 'Copiar código',
		openInBrowser: 'Abrir en navegador',
		cancel: 'Cancelar',
		completed: 'He completado la autenticación',
	},
	conflictView: {
		title: 'Conflictos de sincronización',
		titleWithCount: 'Conflictos de sincronización ({{count}})',
		empty: 'No hay conflictos que resolver.',
		subtitleFile: '{{count}} archivo con conflictos',
		subtitleFiles: '{{count}} archivos con conflictos',
		acceptAllCurrent: 'Aceptar todos los actuales',
		acceptAllIncoming: 'Aceptar todos los entrantes',
		currentLabel: 'Actual (local)',
		incomingLabel: 'Entrante (remoto)',
		modified: 'Modificado: {{time}}',
		size: 'Tamaño: {{size}}',
		binaryDiffUnavailable: 'Archivo binario — diff no disponible',
		acceptCurrent: 'Aceptar cambio actual',
		acceptIncoming: 'Aceptar cambio entrante',
		acceptBoth: 'Aceptar ambos cambios',
		unchangedLines: '... {{count}} líneas sin cambios ...',
		resolveError: 'No se pudo completar la resolución de conflictos.',
		diffLoadError: 'No se pudo cargar el diff',
	},
	largeDeleteModal: {
		title: 'Sincronización OneDrive: eliminación masiva detectada',
		summaryFile:
			'Esta sincronización eliminaría {{total}} archivo (umbral: {{threshold}}). Revisa antes de continuar — esto podría indicar un cambio remoto no deseado o una eliminación local accidental.',
		summaryFiles:
			'Esta sincronización eliminaría {{total}} archivos (umbral: {{threshold}}). Revisa antes de continuar — esto podría indicar un cambio remoto no deseado o una eliminación local accidental.',
		localDeletesFile:
			'{{count}} archivo sería eliminado de esta bóveda (impulsado por cambios remotos)',
		localDeletesFiles:
			'{{count}} archivos serían eliminados de esta bóveda (impulsados por cambios remotos)',
		remoteDeletesFile:
			'{{count}} archivo sería eliminado de OneDrive (impulsado por eliminaciones locales)',
		remoteDeletesFiles:
			'{{count}} archivos serían eliminados de OneDrive (impulsados por eliminaciones locales)',
		hint: 'Si cancelas o deshabilitas, el cursor delta se preserva para que el mismo plan sea re-verificado en la próxima sincronización. Nada ha sido eliminado aún.',
		cancelSync: 'Cancelar sincronización',
		disablePlugin: 'Deshabilitar plugin',
		proceed: 'Proceder (solo esta sincronización)',
		remainingSample: '... y {{count}} más.',
		remainingSamples: '... y {{count}} más.',
	},
	settings: {
		auth: {
			heading: 'Autenticación',
			accountType: {
				name: 'Tipo de cuenta',
				desc: 'Elige con qué tipo de cuenta de Microsoft te estás conectando.',
				personal: 'Personal (cuenta de Microsoft)',
				workSchool: 'Trabajo o escuela (cualquier organización)',
				tenant: 'Trabajo o escuela (organización específica)',
				tenantIdName: 'ID de inquilino',
				tenantIdDesc: 'El ID de inquilino (directorio) de Entra ID contra el que iniciar sesión.',
				tenantIdPlaceholder: 'p. ej. 11111111-1111-1111-1111-111111111111',
				appFolderUnavailable:
					'El modo de carpeta de la app no está disponible para cuentas de trabajo o escuela.',
				reconnectRequired: ' Cambiar esto requiere reconectar.',
			},
			accessMode: {
				name: 'Modo de acceso a OneDrive',
				appFolder: 'Carpeta de aplicación (Recomendado)',
				fullAccess: 'Acceso completo (Avanzado)',
				appFolderDesc:
					'Carpeta de aplicación segura y aislada en OneDrive. No requiere configuración.',
				fullAccessDesc:
					'Sincronizar a cualquier carpeta, compartir con otros. Requiere más permisos.',
				reconnectRequired: ' Cambiar modos puede requerir re-autenticación.',
			},
			connectionStatus: {
				name: 'Estado de conexión',
				connectedAs: 'Conectado como: {{displayName}} ({{userPrincipalName}})',
				connectedAccountUnknown: 'Conectado (nombre de la cuenta no disponible)',
				notConnected: 'No conectado',
				connect: 'Conectar a OneDrive',
				disconnect: 'Desconectar',
				connectSuccess: 'Conectado exitosamente a OneDrive',
				disconnectSuccess: 'Desconectado de OneDrive',
				connectFailed: 'Error al conectar: {{message}}',
				unknownError: 'Error desconocido',
			},
		},
		syncFolder: {
			heading: 'Carpeta de sincronización',
			remoteFolder: 'Carpeta remota',
			notSelected: '(no seleccionada)',
			sharedFolder: '{{path}} (carpeta compartida)',
			browse: 'Examinar...',
			connectFirst: 'Conecta a OneDrive primero, luego selecciona una carpeta de sincronización.',
			vaultSubfolder: 'Subcarpeta de bóveda',
			vaultSubfolderDesc: 'Actual: {{path}}. Usa una subcarpeta para aislar esta bóveda de otras.',
			appFolderRoot: '/Apps/ObsidianOneDrive/ (raíz de carpeta de aplicación)',
			appFolderLabel: 'Carpeta de aplicación',
			useAppFolderRoot: 'Usar raíz de carpeta de aplicación',
		},
		sync: {
			heading: 'Configuración de sincronización',
			automaticInterval: {
				name: 'Intervalo de sincronización automática',
				desc: 'Establecer en 0 para sincronización manual solamente (recomendado para duración de batería)',
				currentValue: 'Actual: cada {{minutes}} minutos.',
				currentDisabled: 'Actual: solo sincronización manual.',
				resetTooltip: 'Restablecer a predeterminado',
			},
			syncOnFileChange: {
				name: 'Sync on file change',
				desc: 'Automatically sync when files are modified. Disable to prevent syncing while actively editing — only the periodic interval and manual sync will run.',
			},
			fileChangeSyncDelay: {
				name: 'Delay before syncing changes',
				desc: 'How long to wait after your last edit before syncing. Each edit restarts the wait, so a longer delay batches continuous editing into fewer syncs.',
				threeSeconds: '3 seconds (default)',
				fiveSeconds: '5 seconds',
				tenSeconds: '10 seconds',
				thirtySeconds: '30 seconds',
				sixtySeconds: '60 seconds',
			},
			startupDelay: {
				name: 'Retraso de sincronización al inicio',
				desc: 'Retraso antes de la primera sincronización después de que Obsidian inicie (0 = deshabilitado)',
				disabled: 'Deshabilitado',
				oneSecond: '1 segundo',
				tenSeconds: '10 segundos (recomendado)',
				thirtySeconds: '30 segundos',
			},
			conflictResolution: {
				name: 'Resolución de conflictos',
				desc: 'Cómo manejar archivos modificados tanto local como remotamente',
				lastWriteWins: 'Última escritura gana',
				createDuplicate: 'Crear duplicado',
				manual: 'Manual (revisar conflictos con diff)',
			},
			notificationLevel: {
				name: 'Notificaciones',
				desc: 'Controla qué notificaciones de sincronización se muestran. "Todas" muestra mensajes de progreso y éxito. "Solo errores" suprime los mensajes informativos, ideal cuando se sincroniza con cada cambio de archivo.',
				all: 'Todas las notificaciones',
				errors: 'Solo errores y conflictos',
				off: 'Desactivado',
			},
			appSettings: {
				name: 'Sincronizar ajustes de aplicación',
				desc: 'Sincronizar {{configDir}}/app.json, {{configDir}}/appearance.json, y {{configDir}}/hotkeys.json para mantener apariencia y atajos consistentes entre dispositivos.',
			},
			plugins: {
				name: 'Sincronizar plugins',
				desc: 'Sincronizar {{configDir}}/community-plugins.json, {{configDir}}/core-plugins.json, manifiestos de plugins, y binarios de plugins (main.js, styles.css).',
			},
			pluginData: {
				name: 'Sincronizar datos de plugins',
				desc: 'También sincroniza el archivo de configuración data.json de cada plugin. Los datos de OneDrive Sync permanecen en el dispositivo. Advertencia: los datos de los plugins pueden ser específicos del dispositivo y causar conflictos; actívalo solo si entiendes el comportamiento de sincronización del plugin.',
			},
			cssSnippets: {
				name: 'Sincronizar fragmentos CSS',
				desc: 'Sincronizar fragmentos CSS de {{configDir}}/snippets/ para mantener los estilos personalizados consistentes entre dispositivos.',
			},
			bookmarks: {
				name: 'Sincronizar marcadores',
				desc: 'Sincronizar {{configDir}}/bookmarks.json para mantener los marcadores consistentes entre dispositivos.',
			},
			additionalFolders: {
				name: 'Additional folders to sync',
				desc: 'Advanced, this device only: hidden top-level folders (such as .claude) to sync, one per line. A device that does not list a folder neither uploads nor downloads it. Every file inside is checked on each sync, so keep these folders small or use .syncIgnore.',
				placeholder: '.claude',
				rejected:
					'Ignored {{folders}}: only hidden top-level folders (starting with ".") other than the config folder can be added here.',
			},
			excludedFolders: {
				name: 'Excluded folders',
				desc: 'This device only. Enter one vault-relative folder per line. Each entry excludes that folder and everything under it. Existing files stay on this device and in OneDrive.',
				placeholder: 'Attachments/PDFs',
				rejected:
					'Ignored {{folders}}. Use vault-relative folder paths without "." or ".." segments.',
			},
			status: {
				name: 'Estado de sincronización',
				desc: 'Estado: {{status}} · Última sincronización: {{lastSync}} · Progreso: {{progress}} · Conflictos: {{conflicts}}',
				notSyncedYet: 'Sin sincronizar aún',
				starting: 'Iniciando...',
				noProgress: '—',
				conflictsPending: '{{count}} pendientes',
				noConflicts: 'Ninguno',
				syncNow: 'Sincronizar ahora',
				connectTooltip: 'Conecta a OneDrive primero',
				selectFolderTooltip: 'Selecciona una carpeta de sincronización primero',
				syncing: 'Sincronizando',
				idle: 'Inactivo',
				error: 'Error',
				disconnected: 'Desconectado',
			},
		},
		advanced: {
			heading: 'Avanzado',
			logLevel: {
				name: 'Nivel de registro',
				desc: 'Controla cuánto detalle se escribe en la consola y archivo de registro de bóveda',
				off: 'Apagado',
				error: 'Error',
				warn: 'Advertencia',
				info: 'Info',
				debug: 'Depuración',
			},
			largeDeleteThreshold: {
				name: 'Umbral de advertencia de eliminación masiva',
				desc: 'Pausar y preguntar antes de una sincronización que eliminaría esta cantidad de archivos. Ayuda a detectar eliminaciones remotas no deseadas o eliminaciones locales accidentales. Establecer en 0 para deshabilitar.',
				placeholder: '25',
			},
			remotePath: {
				name: 'Ruta remota',
				desc: 'Los archivos se sincronizan a una carpeta de aplicación dedicada en OneDrive/Apps/',
			},
			resetSyncToken: {
				name: 'Reiniciar token de sincronización',
				desc: 'Forzar una re-lectura completa desde OneDrive en la próxima sincronización. Usar si los archivos parecen faltar o estar desactualizados.',
				button: 'Reiniciar token de sincronización',
			},
			reconcileFromCloud: {
				name: 'Reconciliar desde la nube',
				desc: 'Tratar la nube como autoritativa. Elimina archivos locales que ya no existen en OneDrive y descarga lo que falta. Usar cuando Reiniciar Token de Sincronización no ha limpiado archivos locales obsoletos. Los cambios previstos requieren confirmación.',
				button: 'Reconciliar desde la nube',
			},
			reconcileToCloud: {
				name: 'Force upload local to cloud',
				desc: 'Treat the local vault as authoritative. Uploads local files that differ from OneDrive and deletes remote files that no longer exist locally. Use to recover from cloud-side corruption or a bad sync. Planned changes require confirmation.',
				button: 'Force upload local to cloud',
			},
			customClientId: {
				toggleName: 'Usar ID de cliente personalizado',
				toggleDesc:
					'Usa tu propio registro de aplicación Azure AD. Consulta el README para instrucciones de configuración.',
				name: 'ID de cliente personalizado',
				desc: 'Tu ID de Aplicación (cliente) de Azure AD',
				helpPrefix: 'Consulta ',
				requiredNote: ' Requerido para cuentas de trabajo o escuela.',
				helpLink: 'Guía de configuración de ID de cliente personalizado',
				helpSuffix: ' en el README.',
			},
		},
		experimental: {
			heading: 'Experimental',
			description:
				'Estos ajustes pueden mejorar el rendimiento pero no están completamente probados. Usar bajo tu propio riesgo.',
			skipFolderChecks: {
				name: 'Omitir verificaciones de existencia de carpetas',
				desc: 'Omitir llamadas API para verificar que las carpetas existen antes de cargar. OneDrive crea carpetas padre automáticamente, así que esto generalmente es seguro y más rápido.',
			},
			maxConcurrentOperations: {
				name: 'Máximo de operaciones concurrentes',
				desc: 'Número máximo de operaciones de carga/descarga en paralelo. Valores más altos pueden acelerar sincronizaciones grandes pero podrían alcanzar límites de tasa.',
				placeholder: '4',
			},
			useAtomicMoves: {
				name: 'Usar movimientos atómicos',
				desc: 'Usar la API nativa de movimiento de OneDrive para renombrar/mover archivos en lugar de eliminar + re-cargar. Más eficiente y evita archivos duplicados si se pierde el estado de sincronización.',
			},
			pullOnlyMode: {
				name: 'Modo solo lectura (solo descargar)',
				desc: 'Solo descargar cambios remotos de OneDrive. Las ediciones locales no se subirán. Útil para vaults de solo lectura o recuperación de backup. Al desactivar, los cambios locales se sincronizarán en el siguiente ciclo.',
			},
		},
	},
} as const;
