export const de = {
	commands: {
		syncNow: 'Jetzt synchronisieren',
		connect: 'Mit OneDrive verbinden',
		disconnect: 'Von OneDrive trennen',
		forceFullSync: 'Vollständige Synchronisierung erzwingen (Synchronisierungsstatus neu aufbauen)',
		reconcileFromCloud: 'Von Cloud abgleichen (Cloud-basierte Wiederherstellung)',
		reconcileToCloud: 'Force upload local to cloud (overwrite everything on OneDrive)',
		showConflicts: 'Synchronisierungskonflikte anzeigen',
		devCreateTestConflict: 'DEV: Testkonflikt erstellen (zum Testen der Konflikt-Oberfläche)',
	},
	ribbon: {
		syncNow: 'OneDrive: Jetzt synchronisieren',
	},
	progress: {
		files: '{{completed}}/{{total}} Dateien',
		syncing: 'Synchronisiere',
		reconciling: 'Abgleichen',
		starting: 'starte...',
		fetchingRemoteChanges: 'hole Remote-Änderungen...',
		planning: 'plane...',
		listingCloud: 'liste Cloud auf...',
		advancingDeltaCursor: 'verschiebe Delta-Cursor...',
		notice: '{{label}}: {{progress}}',
		noticeWithEllipsis: '{{label}}: {{progress}}...',
	},
	statusBar: {
		syncingWithProgress: 'Synchronisiere: {{progress}}',
		syncing: 'Synchronisiere...',
		syncError: 'Synchronisierungsfehler',
		notConnected: 'Nicht verbunden',
		conflict: '{{count}} Konflikt',
		conflicts: '{{count}} Konflikte',
		notSyncedYet: 'Noch nicht synchronisiert',
		syncedJustNow: 'Gerade synchronisiert',
		syncedMinutesAgo: 'Vor {{minutes}}m synchronisiert',
		syncedHoursAgo: 'Vor {{hours}}h synchronisiert',
		syncedDaysAgo: 'Vor {{days}}T synchronisiert',
		tooltipLastSynced: 'OneDrive: Zuletzt synchronisiert um {{time}}',
		tooltipReady: 'OneDrive: Bereit zur Synchronisierung',
		tooltipSyncing: 'OneDrive: Dateien werden synchronisiert...',
		tooltipError:
			'OneDrive: Synchronisierungsfehler. Bei aktivierter Protokollierung findest du Details im Ordner {{folder}} in deinem Tresor.',
		tooltipDisconnected: 'OneDrive: Nicht verbunden. In Einstellungen verbinden.',
		tooltipDefault: 'OneDrive',
	},
	mobileProgress: {
		withProgress: 'OneDrive-Synchronisierung: {{progress}}',
		inProgress: 'OneDrive-Synchronisierung läuft...',
	},
	notices: {
		common: {
			unknownError: 'Unbekannter Fehler',
		},
		auth: {
			expired: 'OneDrive-Authentifizierung abgelaufen. Bitte neu verbinden.',
			clientInitFailed: 'Fehler beim Initialisieren des OneDrive-Clients. Bitte neu verbinden.',
			connectSuccess: 'Erfolgreich mit OneDrive verbunden',
			connectFailed: 'Verbindung zu OneDrive fehlgeschlagen: {{message}}',
			disconnectSuccess: 'Von OneDrive getrennt',
			customClientIdRequired:
				'Geschäfts- und Schulkonten benötigen eine benutzerdefinierte Client-ID. In der Einrichtungsdokumentation erfahren Sie, wie Sie Ihre eigene Anwendung registrieren.',
			tenantIdRequired: 'Für den Kontotyp „Mandant“ ist eine Mandanten-ID erforderlich.',
			reconnectRequiredIdentityChanged:
				'Kontoeinstellungen geändert. Bitte erneut mit OneDrive verbinden.',
			accessModeSwitchedToFullAccess:
				'Der App-Ordner-Modus ist für geschäftliche und Schulkonten nicht verfügbar. Der Zugriffsmodus wurde auf Vollzugriff umgestellt.',
			deviceCodeRequestFailed: 'Gerätecode konnte nicht angefordert werden: {{message}}',
			deviceCodeAuthenticationFailed: 'Anmeldung fehlgeschlagen: {{message}}',
			authorizationDeclined: 'Autorisierung wurde abgelehnt',
			deviceCodeExpired: 'Der Gerätecode ist abgelaufen. Bitte versuche es erneut.',
			deviceCodeNetworkErrors:
				'Wiederholte Netzwerkfehler bei der Anmeldung. Prüfe deine Verbindung und versuche es erneut.',
			deviceCodeCancelled: 'Anmeldung abgebrochen',
			entra: {
				conditionalAccessBlocked:
					'Die Richtlinie Ihrer Organisation blockiert diese Anmeldemethode. Wenden Sie sich an Ihren Administrator oder verwenden Sie ein anderes Gerät.',
				appNotAuthorized:
					'Diese Anwendung ist in Ihrer Organisation noch nicht genehmigt. Bitten Sie einen Administrator, die App-Registrierung zu genehmigen.',
				accountTypeMismatch:
					'Das angemeldete Konto stimmt nicht mit dem konfigurierten Kontotyp überein. Überprüfen Sie den Kontotyp in den Einstellungen.',
			},
		},
		sync: {
			stateCleared:
				'Synchronisierungsstatus gelöscht. Vollständige Synchronisierung wird ausgeführt...',
			notConnected: 'Nicht mit OneDrive verbunden. Bitte in Einstellungen verbinden.',
			selectFolderFirst:
				'Bitte wählen Sie zuerst einen Synchronisierungsordner in den Einstellungen.',
			engineNotInitialized: 'Synchronisierungs-Engine nicht initialisiert. Bitte neu verbinden.',
			initializing:
				'Die Synchronisierung wird noch initialisiert. Bitte versuchen Sie es gleich erneut.',
			alreadyInProgress: 'Synchronisierung läuft bereits',
			resolveConflictsBeforeAccessModeChange:
				'Löse ausstehende Synchronisierungskonflikte, bevor du den Zugriffsmodus änderst.',
			failed: 'Synchronisierung fehlgeschlagen: {{message}}',
			folderSet: 'Synchronisierungsordner gesetzt auf: {{path}}',
			folderSetShared: 'Synchronisierungsordner gesetzt auf: {{path}} (freigegeben)',
			reset:
				'Synchronisierung zurückgesetzt. Delta-Cursor, Dateistatus und letzte Synchronisierung gelöscht. Die nächste Synchronisierung wird von OneDrive neu einlesen und lokale Dateien abgleichen.',
			disabledAfterLargeDelete:
				'OneDrive-Synchronisierung: deaktiviert. Untersuchen Sie die Löschungen, dann aktivieren Sie das Plugin erneut.',
			cancelledAfterLargeDelete:
				'OneDrive-Synchronisierung: abgebrochen. Die ausstehenden Löschungen wurden nicht angewendet.',
			noFilesToSync:
				'OneDrive-Synchronisierung: Keine Dateien zum Synchronisieren. Erst Dateien bearbeiten oder erstellen.',
			deviceTypeSyncHint:
				'Hinweis: "App-Einstellungen synchronisieren" und "Plugins synchronisieren" sind standardmäßig deaktiviert. Aktivieren Sie sie nur für ähnliche Gerätetypen (Desktop↔Desktop oder Mobil↔Mobil), sonst können Konflikte bei Shortcuts/Layout/Plugins auftreten.',
			file: 'Datei',
			files: 'Dateien',
			conflict: 'Konflikt',
			conflicts: 'Konflikte',
			conflictsNeedResolution:
				'OneDrive-Synchronisierung: {{syncedCount}} {{fileLabel}} synchronisiert, {{conflictCount}} {{conflictLabel}} müssen gelöst werden',
			completedWithDeferred:
				'OneDrive sync: {{syncedCount}} {{fileLabel}} synced; {{retryCount}} {{retryLabel}} will retry automatically ({{lockedCount}} locked/deferred)',
			folderChangesFailed:
				'OneDrive-Synchronisierung: {{count}} Ordneränderung(en) konnten nicht auf OneDrive übernommen werden. Aktiviere das Debug-Protokoll für Details.',
			engineFailed: 'OneDrive-Synchronisierung fehlgeschlagen: {{message}}',
		},
		reconcile: {
			notConnected: 'Von Cloud abgleichen: nicht mit OneDrive verbunden.',
			selectFolderFirst:
				'Von Cloud abgleichen: zuerst einen Synchronisierungsordner in den Einstellungen auswählen.',
			engineNotInitialized: 'Von Cloud abgleichen: Synchronisierungs-Engine nicht initialisiert.',
			alreadyInProgress: 'Von Cloud abgleichen: eine Synchronisierung läuft bereits.',
			listing: 'Von Cloud abgleichen: OneDrive wird aufgelistet...',
			cancelled: 'Abgleich von Cloud abgebrochen.',
			alreadyInSync: 'Von Cloud abgleichen: bereits synchronisiert.',
			complete:
				'Abgleich von Cloud abgeschlossen: {{downloaded}} heruntergeladen, {{deleted}} gelöscht, {{refreshed}} aktualisiert.',
			failed: 'Abgleich von Cloud fehlgeschlagen: {{message}}',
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
			noFileFound: 'OneDrive DEV: Keine Datei gefunden, um einen Testkonflikt zu erstellen',
			createdTestConflict: 'OneDrive DEV: Testkonflikt erstellt für "{{path}}"',
		},
	},
	folderBrowser: {
		newFolder: 'Neuer Ordner',
		folderName: 'Ordnername',
		createFolder: 'Erstellen',
		invalidFolderName: 'Geben Sie einen gültigen einzelnen Ordnernamen ein.',
		folderExists: 'Ein Ordner mit diesem Namen existiert bereits.',
		createError: 'Ordner konnte nicht erstellt werden: {{message}}',
		title: 'OneDrive-Ordner auswählen',
		selectCurrent: '"/{{path}}" auswählen',
		selectRoot: 'Gesamtes {{label}} auswählen (Stammverzeichnis)',
		useThisFolder: 'Diesen Ordner verwenden',
		loading: 'Ordner werden geladen...',
		noSubfolders: 'Keine Unterordner',
		shared: 'freigegeben',
		item: '{{count}} Element',
		items: '{{count}} Elemente',
		loadError: 'Fehler beim Laden der Ordner: {{message}}',
		unknownError: 'Unbekannter Fehler',
	},
	rootFolderWarning: {
		title: 'Gesamtes OneDrive synchronisieren?',
		body: 'Sie haben das OneDrive-Stammverzeichnis ausgewählt. Jede Datei auf Ihrem Laufwerk wird in diesen Tresor synchronisiert, und an einem Ort gelöschte Dateien werden auch am anderen gelöscht.',
		hint: 'Das ist normalerweise nicht gewünscht. Wählen Sie stattdessen einen eigenen Unterordner.',
		cancel: 'Abbrechen',
		confirm: 'Gesamtes Laufwerk synchronisieren',
	},
	authModal: {
		title: 'Mit OneDrive verbinden',
		browserInstructions: 'Melden Sie sich im Browser an und kehren Sie dann zu Obsidian zurück.',
		instructions: 'Um Ihr OneDrive-Konto zu verbinden, folgen Sie diesen Schritten:',
		openLinkStep: 'Öffnen Sie diesen Link in Ihrem Browser: {{verificationUri}}',
		enterCodePrefix: 'Geben Sie diesen Code ein: ',
		signInStep: 'Melden Sie sich mit Ihrem Microsoft-Konto an',
		grantPermissionsStep: 'Erteilen Sie die Berechtigungen, wenn Sie dazu aufgefordert werden',
		returnStep: 'Kehren Sie hierher zurück und klicken Sie auf "Authentifizierung abgeschlossen"',
		verificationUrl: 'Verifizierungs-URL',
		copyUrl: 'URL kopieren',
		copyFailed: 'Der Anmeldelink konnte nicht kopiert werden.',
		copied: 'Kopiert!',
		userCode: 'Benutzercode',
		copyCode: 'Code kopieren',
		openInBrowser: 'Im Browser öffnen',
		cancel: 'Abbrechen',
		completed: 'Authentifizierung abgeschlossen',
	},
	conflictView: {
		title: 'Synchronisierungskonflikte',
		titleWithCount: 'Synchronisierungskonflikte ({{count}})',
		empty: 'Keine Konflikte zu lösen.',
		subtitleFile: '{{count}} Datei mit Konflikten',
		subtitleFiles: '{{count}} Dateien mit Konflikten',
		acceptAllCurrent: 'Alle aktuellen akzeptieren',
		acceptAllIncoming: 'Alle eingehenden akzeptieren',
		currentLabel: 'Aktuell (lokal)',
		incomingLabel: 'Eingehend (remote)',
		modified: 'Geändert: {{time}}',
		size: 'Größe: {{size}}',
		binaryDiffUnavailable: 'Binärdatei — Diff nicht verfügbar',
		acceptCurrent: 'Aktuelle Änderung akzeptieren',
		acceptIncoming: 'Eingehende Änderung akzeptieren',
		acceptBoth: 'Beide Änderungen akzeptieren',
		unchangedLines: '... {{count}} unveränderte Zeilen ...',
		resolveError: 'Die Konfliktauflösung konnte nicht abgeschlossen werden.',
		diffLoadError: 'Diff konnte nicht geladen werden',
	},
	largeDeleteModal: {
		title: 'OneDrive-Synchronisierung: große Löschung erkannt',
		summaryFile:
			'Diese Synchronisierung würde {{total}} Datei löschen (Schwellenwert: {{threshold}}). Überprüfen Sie vor dem Fortfahren — dies könnte auf eine unbeabsichtigte Remote-Änderung oder versehentliche lokale Löschung hinweisen.',
		summaryFiles:
			'Diese Synchronisierung würde {{total}} Dateien löschen (Schwellenwert: {{threshold}}). Überprüfen Sie vor dem Fortfahren — dies könnte auf eine unbeabsichtigte Remote-Änderung oder versehentliche lokale Löschung hinweisen.',
		localDeletesFile:
			'{{count}} Datei würde aus diesem Tresor entfernt werden (verursacht durch Remote-Änderungen)',
		localDeletesFiles:
			'{{count}} Dateien würden aus diesem Tresor entfernt werden (verursacht durch Remote-Änderungen)',
		remoteDeletesFile:
			'{{count}} Datei würde aus OneDrive entfernt werden (verursacht durch lokale Löschungen)',
		remoteDeletesFiles:
			'{{count}} Dateien würden aus OneDrive entfernt werden (verursacht durch lokale Löschungen)',
		hint: 'Wenn Sie abbrechen oder deaktivieren, wird der Delta-Cursor beibehalten, sodass derselbe Plan bei der nächsten Synchronisierung erneut geprüft wird. Es wurde noch nichts gelöscht.',
		cancelSync: 'Synchronisierung abbrechen',
		disablePlugin: 'Plugin deaktivieren',
		proceed: 'Fortfahren (nur diese Synchronisierung)',
		remainingSample: '... und {{count}} mehr.',
		remainingSamples: '... und {{count}} mehr.',
	},
	settings: {
		about: {
			version: 'Version {{version}}',
			github: 'Auf GitHub ansehen',
			disclaimer: 'Inoffizielles Plugin. Keine Verbindung zu Microsoft oder Obsidian.',
			credit: 'Mit ♥ von Jeff Steinbok entwickelt',
		},
		support: {
			name: 'Support',
			desc: 'Hier finden Sie Hilfe, können ein Problem melden oder Diagnosedaten kopieren.',
			docs: 'Dokumentation öffnen',
			bug: 'Fehler melden',
			copy: 'Diagnosedaten kopieren',
			copied: 'Diagnosedaten in die Zwischenablage kopiert.',
			copyFailed: 'Diagnosedaten konnten nicht in die Zwischenablage kopiert werden.',
		},
		auth: {
			heading: 'Authentifizierung',
			accountType: {
				name: 'Kontotyp',
				desc: 'Wählen Sie, mit welcher Art von Microsoft-Konto Sie sich verbinden.',
				personal: 'Privat (Microsoft-Konto)',
				workSchool: 'Geschäftlich oder Schule',
				tenant: 'Geschäftlich oder Schule (bestimmte Organisation)',
				tenantIdName: 'Mandanten-ID',
				tenantIdDesc:
					'Optional: Mandanten-ID (Verzeichnis-ID) für eine organisationsspezifische App.',
				tenantIdPlaceholder: 'z. B. 11111111-1111-1111-1111-111111111111',
				appFolderUnavailable:
					'Der App-Ordner-Modus ist für geschäftliche und Schulkonten nicht verfügbar.',
				reconnectRequired: ' Diese Änderung erfordert eine erneute Verbindung.',
			},
			accessMode: {
				name: 'OneDrive-Zugriffsmodus',
				appFolder: 'App-Ordner (Empfohlen)',
				fullAccess: 'Vollzugriff (Erweitert)',
				appFolderDesc:
					'Sicherer isolierter App-Ordner in OneDrive. Keine Konfiguration erforderlich.',
				fullAccessDesc:
					'In jeden Ordner synchronisieren, mit anderen teilen. Erfordert mehr Berechtigungen.',
				reconnectRequired: ' Moduswechsel kann erneute Authentifizierung erfordern.',
			},
			connectionStatus: {
				name: 'Verbindungsstatus',
				connectedAs: 'Verbunden als: {{displayName}} ({{userPrincipalName}})',
				connectedAccountUnknown: 'Verbunden (Kontoname nicht verfügbar)',
				notConnected: 'Nicht verbunden',
				connect: 'Mit OneDrive verbinden',
				disconnect: 'Trennen',
				connectSuccess: 'Erfolgreich mit OneDrive verbunden',
				disconnectSuccess: 'Von OneDrive getrennt',
				connectFailed: 'Verbindung fehlgeschlagen: {{message}}',
				unknownError: 'Unbekannter Fehler',
			},
		},
		syncFolder: {
			heading: 'Synchronisierungsordner',
			remoteFolder: 'Remote-Ordner',
			notSelected: '(nicht ausgewählt)',
			sharedFolder: '{{path}} (freigegebener Ordner)',
			browse: 'Durchsuchen...',
			connectFirst: 'Erst mit OneDrive verbinden, dann einen Synchronisierungsordner auswählen.',
			vaultSubfolder: 'Tresor-Unterordner',
			vaultSubfolderDesc:
				'Aktuell: {{path}}. Verwenden Sie einen Unterordner, um diesen Tresor von anderen zu isolieren.',
			appFolderRoot: '/Apps/ObsidianOneDrive/ (App-Ordner-Stamm)',
			appFolderLabel: 'App-Ordner',
			useAppFolderRoot: 'App-Ordner-Stamm verwenden',
		},
		sync: {
			heading: 'Synchronisierungskonfiguration',
			automaticInterval: {
				name: 'Automatisches Synchronisierungsintervall',
				desc: 'Auf 0 setzen für nur manuelle Synchronisierung (empfohlen für Akkulaufzeit)',
				currentValue: 'Aktuell: alle {{minutes}} Minuten.',
				currentDisabled: 'Aktuell: nur manuelle Synchronisierung.',
				resetTooltip: 'Auf Standard zurücksetzen',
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
				name: 'Startverzögerung der Synchronisierung',
				desc: 'Verzögerung vor der ersten Synchronisierung nach Obsidian-Start (0 = deaktiviert)',
				disabled: 'Deaktiviert',
				oneSecond: '1 Sekunde',
				tenSeconds: '10 Sekunden (empfohlen)',
				thirtySeconds: '30 Sekunden',
			},
			conflictResolution: {
				name: 'Konfliktlösung',
				desc: 'Wie Dateien behandelt werden, die sowohl lokal als auch remote geändert wurden',
				lastWriteWins: 'Letzte Schreibung gewinnt',
				createDuplicate: 'Duplikat erstellen',
				manual: 'Manuell (Konflikte mit Diff überprüfen)',
			},
			notificationLevel: {
				name: 'Benachrichtigungen',
				desc: 'Steuert, welche Synchronisierungsbenachrichtigungen angezeigt werden. „Alle" zeigt Fortschritts- und Erfolgsmeldungen. „Nur Fehler" unterdrückt informative Meldungen – ideal bei automatischer Synchronisierung bei Dateiänderungen.',
				all: 'Alle Benachrichtigungen',
				errors: 'Nur Fehler und Konflikte',
				off: 'Aus',
			},
			appSettings: {
				name: 'App-Einstellungen synchronisieren',
				desc: '{{configDir}}/app.json, {{configDir}}/appearance.json und {{configDir}}/hotkeys.json synchronisieren, um Aussehen und Hotkeys auf allen Geräten konsistent zu halten.',
			},
			plugins: {
				name: 'Plugins synchronisieren',
				desc: '{{configDir}}/community-plugins.json, {{configDir}}/core-plugins.json, Plugin-Manifeste und Plugin-Binärdateien (main.js, styles.css) synchronisieren.',
			},
			pluginData: {
				name: 'Plugin-Daten synchronisieren',
				desc: 'Synchronisiert zusätzlich die data.json-Einstellungsdatei jedes Plugins. Die eigenen Daten von OneDrive Sync bleiben gerätespezifisch. Warnung: Plugin-Daten können gerätespezifisch sein und Konflikte verursachen; nur aktivieren, wenn du das Synchronisierungsverhalten des Plugins verstehst.',
			},
			cssSnippets: {
				name: 'CSS-Snippets synchronisieren',
				desc: 'CSS-Snippets aus {{configDir}}/snippets/ synchronisieren, um benutzerdefinierte Stile geräteübergreifend konsistent zu halten.',
			},
			bookmarks: {
				name: 'Lesezeichen synchronisieren',
				desc: '{{configDir}}/bookmarks.json synchronisieren, um Lesezeichen geräteübergreifend konsistent zu halten.',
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
				name: 'Synchronisierungsstatus',
				desc: 'Status: {{status}} · Letzte Sync: {{lastSync}} · Fortschritt: {{progress}} · Konflikte: {{conflicts}}',
				notSyncedYet: 'Noch nicht synchronisiert',
				starting: 'Starte...',
				noProgress: '—',
				conflictsPending: '{{count}} ausstehend',
				noConflicts: 'Keine',
				syncNow: 'Jetzt synchronisieren',
				connectTooltip: 'Erst mit OneDrive verbinden',
				selectFolderTooltip: 'Erst einen Synchronisierungsordner auswählen',
				syncing: 'Synchronisiere',
				idle: 'Leerlauf',
				error: 'Fehler',
				disconnected: 'Getrennt',
			},
		},
		advanced: {
			deviceCodeFallback: {
				name: 'Anmeldung mit Gerätecode verwenden',
				desc: 'Gerätecode statt Browseranmeldung verwenden. Einige Organisationen blockieren diese Methode.',
			},
			heading: 'Erweitert',
			logLevel: {
				name: 'Protokollebene',
				desc: 'Steuert, wie viel Detail in die Konsole und Tresor-Protokolldatei geschrieben wird',
				off: 'Aus',
				error: 'Fehler',
				warn: 'Warnung',
				info: 'Info',
				debug: 'Debug',
			},
			largeDeleteThreshold: {
				name: 'Schwellenwert für Warnung bei großer Löschung',
				desc: 'Pausieren und fragen, bevor eine Synchronisierung diese Anzahl von Dateien löschen würde. Hilft, unbeabsichtigte Remote-Löschungen oder versehentliche lokale Löschungen zu erkennen. Auf 0 setzen zum Deaktivieren.',
				placeholder: '25',
			},
			remotePath: {
				name: 'Remote-Pfad',
				desc: 'Dateien werden in einen dedizierten App-Ordner in OneDrive/Apps/ synchronisiert',
			},
			resetSyncToken: {
				name: 'Synchronisierungs-Token zurücksetzen',
				desc: 'Erzwingt ein vollständiges Neueinlesen von OneDrive bei der nächsten Synchronisierung. Verwenden, wenn Dateien zu fehlen scheinen oder veraltet sind.',
				button: 'Synchronisierungs-Token zurücksetzen',
			},
			reconcileFromCloud: {
				name: 'Von Cloud abgleichen',
				desc: 'Cloud als autoritativ behandeln. Löscht lokale Dateien, die nicht mehr in OneDrive existieren, und lädt fehlende herunter. Verwenden, wenn "Synchronisierungs-Token zurücksetzen" veraltete lokale Dateien nicht bereinigt hat. Geplante Änderungen müssen bestätigt werden.',
				button: 'Von Cloud abgleichen',
			},
			reconcileToCloud: {
				name: 'Force upload local to cloud',
				desc: 'Treat the local vault as authoritative. Uploads local files that differ from OneDrive and deletes remote files that no longer exist locally. Use to recover from cloud-side corruption or a bad sync. Planned changes require confirmation.',
				button: 'Force upload local to cloud',
			},
			customClientId: {
				toggleName: 'Benutzerdefinierte Client-ID verwenden',
				toggleDesc: 'Verwenden Sie Ihre eigene Azure AD-App-Registrierung.',
				name: 'Benutzerdefinierte Client-ID',
				desc: 'Optional: Azure AD-Anwendungs-(Client-)ID. Leer lassen für den Standard.',
				requiredNote: ' Für Geschäfts- und Schulkonten erforderlich.',
				helpLink: 'Anleitung zur Einrichtung einer benutzerdefinierten Client-ID',
			},
		},
		experimental: {
			heading: 'Experimentell',
			description:
				'Diese Einstellungen können die Leistung verbessern, sind aber nicht vollständig getestet. Verwendung auf eigene Gefahr.',
			skipFolderChecks: {
				name: 'Ordner-Existenzprüfungen überspringen',
				desc: 'API-Aufrufe überspringen, um zu überprüfen, ob Ordner vor dem Hochladen existieren. OneDrive erstellt automatisch übergeordnete Ordner, daher ist dies normalerweise sicher und schneller.',
			},
			maxConcurrentOperations: {
				name: 'Maximale gleichzeitige Operationen',
				desc: 'Maximale Anzahl paralleler Upload-/Download-Operationen. Höhere Werte können große Synchronisierungen beschleunigen, könnten aber Ratenbegrenzungen erreichen.',
				placeholder: '4',
			},
			useAtomicMoves: {
				name: 'Atomare Verschiebungen verwenden',
				desc: 'OneDrives native Verschiebungs-API für Dateiumbenennung/-verschiebung verwenden, anstatt Löschen + Neu-Hochladen. Effizienter und vermeidet doppelte Dateien, wenn der Synchronisierungsstatus verloren geht.',
			},
			pullOnlyMode: {
				name: 'Nur-Lesen-Modus (nur herunterladen)',
				desc: 'Nur Remote-Änderungen von OneDrive herunterladen. Lokale Bearbeitungen werden nicht hochgeladen. Nützlich für schreibgeschützte Vaults oder Backup-Wiederherstellung. Bei Deaktivierung werden lokale Änderungen im nächsten Zyklus synchronisiert.',
			},
		},
	},
} as const;
