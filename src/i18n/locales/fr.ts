export const fr = {
	commands: {
		syncNow: 'Synchroniser maintenant',
		connect: 'Connecter à OneDrive',
		disconnect: 'Déconnecter de OneDrive',
		forceFullSync: 'Forcer une synchronisation complète (reconstruire l’état de synchronisation)',
		reconcileFromCloud: 'Réconcilier depuis le cloud (récupération basée sur le cloud)',
		reconcileToCloud: 'Force upload local to cloud (overwrite everything on OneDrive)',
		showConflicts: 'Afficher les conflits de synchronisation',
		devCreateTestConflict: "DEV: Créer un conflit de test (pour tester l'interface de conflits)",
	},
	ribbon: {
		syncNow: 'OneDrive: Synchroniser maintenant',
	},
	progress: {
		files: '{{completed}}/{{total}} fichiers',
		syncing: 'Synchronisation',
		reconciling: 'Réconciliation',
		starting: 'démarrage...',
		fetchingRemoteChanges: 'récupération des modifications distantes...',
		planning: 'planification...',
		listingCloud: 'listing du cloud...',
		advancingDeltaCursor: 'avancement du curseur delta...',
		notice: '{{label}}: {{progress}}',
		noticeWithEllipsis: '{{label}}: {{progress}}...',
	},
	statusBar: {
		syncingWithProgress: 'Synchronisation: {{progress}}',
		syncing: 'Synchronisation...',
		syncError: 'Erreur de synchronisation',
		notConnected: 'Non connecté',
		conflict: '{{count}} conflit',
		conflicts: '{{count}} conflits',
		notSyncedYet: 'Pas encore synchronisé',
		syncedJustNow: "Synchronisé à l'instant",
		syncedMinutesAgo: 'Synchronisé il y a {{minutes}}m',
		syncedHoursAgo: 'Synchronisé il y a {{hours}}h',
		syncedDaysAgo: 'Synchronisé il y a {{days}}j',
		tooltipLastSynced: 'OneDrive: Dernière synchronisation à {{time}}',
		tooltipReady: 'OneDrive: Prêt à synchroniser',
		tooltipSyncing: 'OneDrive: Synchronisation des fichiers...',
		tooltipError:
			'OneDrive : erreur de synchronisation. Si la journalisation est activée, consultez le dossier {{folder}} de votre coffre.',
		tooltipDisconnected: 'OneDrive: Non connecté. Connectez-vous dans les paramètres.',
		tooltipDefault: 'OneDrive',
	},
	mobileProgress: {
		withProgress: 'Synchronisation OneDrive: {{progress}}',
		inProgress: 'Synchronisation OneDrive en cours...',
	},
	notices: {
		common: {
			unknownError: 'Erreur inconnue',
		},
		auth: {
			expired: 'Authentification OneDrive expirée. Veuillez vous reconnecter.',
			clientInitFailed: "Échec de l'initialisation du client OneDrive. Veuillez vous reconnecter.",
			connectSuccess: 'Connecté avec succès à OneDrive',
			connectFailed: 'Échec de la connexion à OneDrive: {{message}}',
			disconnectSuccess: 'Déconnecté de OneDrive',
			customClientIdRequired:
				'Les comptes professionnels ou scolaires nécessitent un ID client personnalisé. Consultez la documentation de configuration pour enregistrer votre propre application.',
			tenantIdRequired: 'Un ID de locataire est requis pour le type de compte locataire.',
			reconnectRequiredIdentityChanged:
				'Paramètres du compte modifiés. Veuillez vous reconnecter à OneDrive.',
			accessModeSwitchedToFullAccess:
				"Le mode Dossier d'application n'est pas disponible pour les comptes professionnels ou scolaires. Le mode d'accès est passé à Accès complet.",
			deviceCodeRequestFailed: 'Impossible de demander le code d’appareil : {{message}}',
			deviceCodeAuthenticationFailed: 'Échec de l’authentification : {{message}}',
			authorizationDeclined: 'L’utilisateur a refusé l’autorisation',
			deviceCodeExpired: 'Le code d’appareil a expiré. Veuillez réessayer.',
			deviceCodeNetworkErrors:
				'Erreurs réseau répétées pendant l’authentification. Vérifiez votre connexion et réessayez.',
			deviceCodeCancelled: 'Authentification annulée',
			entra: {
				conditionalAccessBlocked:
					'La politique de votre organisation bloque cette méthode de connexion. Contactez votre administrateur ou essayez un autre appareil.',
				appNotAuthorized:
					"Cette application n'est pas encore approuvée dans votre organisation. Demandez à un administrateur d'approuver l'enregistrement de l'application.",
				accountTypeMismatch:
					'Le compte connecté ne correspond pas au type de compte configuré. Vérifiez le type de compte dans les paramètres.',
			},
		},
		sync: {
			stateCleared: "État de synchronisation effacé. Exécution d'une synchronisation complète...",
			notConnected: 'Non connecté à OneDrive. Veuillez vous connecter dans les paramètres.',
			selectFolderFirst:
				"Veuillez d'abord sélectionner un dossier de synchronisation dans les paramètres.",
			engineNotInitialized: 'Moteur de synchronisation non initialisé. Veuillez vous reconnecter.',
			initializing:
				"La synchronisation est encore en cours d'initialisation. Réessayez dans un instant.",
			alreadyInProgress: 'Synchronisation déjà en cours',
			resolveConflictsBeforeAccessModeChange:
				'Résolvez les conflits de synchronisation en attente avant de changer le mode d’accès.',
			failed: 'Synchronisation échouée: {{message}}',
			folderSet: 'Dossier de synchronisation défini sur: {{path}}',
			folderSetShared: 'Dossier de synchronisation défini sur: {{path}} (partagé)',
			reset:
				'Synchronisation réinitialisée. Curseurs delta, états des fichiers et dernière synchronisation effacés. La prochaine synchronisation relira depuis OneDrive et réconciliera les fichiers locaux.',
			disabledAfterLargeDelete:
				'Synchronisation OneDrive: désactivée. Examinez les suppressions, puis réactivez le plugin.',
			cancelledAfterLargeDelete:
				"Synchronisation OneDrive: annulée. Les suppressions en attente n'ont pas été appliquées.",
			noFilesToSync:
				"Synchronisation OneDrive: Aucun fichier à synchroniser. Modifiez ou créez d'abord des fichiers.",
			deviceTypeSyncHint:
				'Astuce : « Synchroniser les paramètres de l’application » et « Synchroniser les plugins » sont désactivés par défaut. Activez-les uniquement entre types d’appareils similaires (bureau↔bureau ou mobile↔mobile), sinon des conflits de raccourcis/mise en page/plugins peuvent survenir.',
			file: 'fichier',
			files: 'fichiers',
			conflict: 'conflit',
			conflicts: 'conflits',
			conflictsNeedResolution:
				'Synchronisation OneDrive: {{syncedCount}} {{fileLabel}} synchronisés, {{conflictCount}} {{conflictLabel}} nécessitent une résolution',
			completedWithDeferred:
				'OneDrive sync: {{syncedCount}} {{fileLabel}} synced; {{retryCount}} {{retryLabel}} will retry automatically ({{lockedCount}} locked/deferred)',
			folderChangesFailed:
				"Synchronisation OneDrive : {{count}} modification(s) de dossier n'ont pas pu être appliquées sur OneDrive. Activez le journal de débogage pour plus de détails.",
			engineFailed: 'Synchronisation OneDrive échouée: {{message}}',
		},
		reconcile: {
			notConnected: 'Réconcilier depuis le cloud: non connecté à OneDrive.',
			selectFolderFirst:
				"Réconcilier depuis le cloud: sélectionnez d'abord un dossier de synchronisation dans les paramètres.",
			engineNotInitialized:
				'Réconcilier depuis le cloud: moteur de synchronisation non initialisé.',
			alreadyInProgress: 'Réconcilier depuis le cloud: une synchronisation est déjà en cours.',
			listing: 'Réconcilier depuis le cloud: listing de OneDrive...',
			cancelled: 'Réconciliation depuis le cloud annulée.',
			alreadyInSync: 'Réconcilier depuis le cloud: déjà synchronisé.',
			complete:
				'Réconciliation depuis le cloud terminée: {{downloaded}} téléchargés, {{deleted}} supprimés, {{refreshed}} actualisés.',
			failed: 'Réconciliation depuis le cloud échouée: {{message}}',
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
			noFileFound: 'OneDrive DEV: Aucun fichier trouvé pour créer un conflit de test',
			createdTestConflict: 'OneDrive DEV: Conflit de test créé pour "{{path}}"',
		},
	},
	folderBrowser: {
		newFolder: 'Nouveau dossier',
		folderName: 'Nom du dossier',
		createFolder: 'Créer',
		invalidFolderName: 'Saisissez un nom valide pour un seul dossier.',
		folderExists: 'Un dossier portant ce nom existe déjà.',
		createError: 'Impossible de créer le dossier : {{message}}',
		title: 'Sélectionner un dossier OneDrive',
		selectCurrent: 'Sélectionner "/{{path}}"',
		selectRoot: 'Sélectionner tout le {{label}} (racine)',
		useThisFolder: 'Utiliser ce dossier',
		loading: 'Chargement des dossiers...',
		noSubfolders: 'Aucun sous-dossier',
		shared: 'partagé',
		item: '{{count}} élément',
		items: '{{count}} éléments',
		loadError: 'Erreur lors du chargement des dossiers: {{message}}',
		unknownError: 'Erreur inconnue',
	},
	rootFolderWarning: {
		title: 'Synchroniser tout votre OneDrive ?',
		body: "Vous avez sélectionné la racine OneDrive. Chaque fichier de votre lecteur sera synchronisé dans ce coffre, et les fichiers supprimés d'un côté seront supprimés de l'autre.",
		hint: "Ce n'est généralement pas souhaitable. Envisagez plutôt de sélectionner un sous-dossier dédié.",
		cancel: 'Annuler',
		confirm: 'Synchroniser tout le lecteur',
	},
	authModal: {
		title: 'Connecter à OneDrive',
		browserInstructions: 'Connectez-vous dans le navigateur, puis revenez dans Obsidian.',
		instructions: 'Pour connecter votre compte OneDrive, suivez ces étapes:',
		openLinkStep: 'Ouvrez ce lien dans votre navigateur: {{verificationUri}}',
		enterCodePrefix: 'Entrez ce code: ',
		signInStep: 'Connectez-vous avec votre compte Microsoft',
		grantPermissionsStep: 'Accordez les permissions lorsque demandé',
		returnStep: 'Revenez ici et cliquez sur "J\'ai terminé l\'authentification"',
		verificationUrl: 'URL de vérification',
		copyUrl: "Copier l'URL",
		copyFailed: 'Impossible de copier le lien de connexion.',
		copied: 'Copié!',
		userCode: 'Code utilisateur',
		copyCode: 'Copier le code',
		openInBrowser: 'Ouvrir dans le navigateur',
		cancel: 'Annuler',
		completed: "J'ai terminé l'authentification",
	},
	conflictView: {
		title: 'Conflits de synchronisation',
		titleWithCount: 'Conflits de synchronisation ({{count}})',
		empty: 'Aucun conflit à résoudre.',
		subtitleFile: '{{count}} fichier avec des conflits',
		subtitleFiles: '{{count}} fichiers avec des conflits',
		acceptAllCurrent: 'Accepter tous les actuels',
		acceptAllIncoming: 'Accepter tous les entrants',
		currentLabel: 'Actuel (local)',
		incomingLabel: 'Entrant (distant)',
		modified: 'Modifié: {{time}}',
		size: 'Taille: {{size}}',
		binaryDiffUnavailable: 'Fichier binaire — diff non disponible',
		acceptCurrent: 'Accepter le changement actuel',
		acceptIncoming: 'Accepter le changement entrant',
		acceptBoth: 'Accepter les deux changements',
		unchangedLines: '... {{count}} lignes inchangées ...',
		resolveError: 'Impossible de terminer la résolution des conflits.',
		diffLoadError: 'Impossible de charger le diff',
	},
	largeDeleteModal: {
		title: 'Synchronisation OneDrive: suppression massive détectée',
		summaryFile:
			'Cette synchronisation supprimerait {{total}} fichier (seuil: {{threshold}}). Vérifiez avant de continuer — cela pourrait indiquer un changement distant non prévu ou une suppression locale accidentelle.',
		summaryFiles:
			'Cette synchronisation supprimerait {{total}} fichiers (seuil: {{threshold}}). Vérifiez avant de continuer — cela pourrait indiquer un changement distant non prévu ou une suppression locale accidentelle.',
		localDeletesFile:
			'{{count}} fichier serait supprimé de ce coffre (dû aux changements distants)',
		localDeletesFiles:
			'{{count}} fichiers seraient supprimés de ce coffre (dus aux changements distants)',
		remoteDeletesFile:
			'{{count}} fichier serait supprimé de OneDrive (dû aux suppressions locales)',
		remoteDeletesFiles:
			'{{count}} fichiers seraient supprimés de OneDrive (dus aux suppressions locales)',
		hint: "Si vous annulez ou désactivez, le curseur delta est préservé pour que le même plan soit revérifié lors de la prochaine synchronisation. Rien n'a encore été supprimé.",
		cancelSync: 'Annuler la synchronisation',
		disablePlugin: 'Désactiver le plugin',
		proceed: 'Procéder (cette synchronisation uniquement)',
		remainingSample: '... et {{count}} de plus.',
		remainingSamples: '... et {{count}} de plus.',
	},
	settings: {
		about: {
			version: 'Version {{version}}',
			github: 'Voir sur GitHub',
			disclaimer: 'Extension non officielle, sans affiliation avec Microsoft ni Obsidian.',
			credit: 'Créé avec ♥ par Jeff Steinbok',
		},
		support: {
			name: 'Assistance',
			desc: 'Trouvez de l’aide, signalez un problème ou copiez les données de diagnostic.',
			docs: 'Ouvrir la documentation',
			bug: 'Signaler un bug',
			copy: 'Copier le diagnostic',
			copied: 'Données de diagnostic copiées dans le presse-papiers.',
			copyFailed: 'Impossible de copier les données de diagnostic dans le presse-papiers.',
		},
		auth: {
			heading: 'Authentification',
			accountType: {
				name: 'Type de compte',
				desc: 'Choisissez le type de compte Microsoft avec lequel vous vous connectez.',
				personal: 'Personnel (compte Microsoft)',
				workSchool: 'Professionnel ou scolaire',
				tenant: 'Professionnel ou scolaire (organisation spécifique)',
				tenantIdName: 'ID de locataire',
				tenantIdDesc:
					"Facultatif : ID de locataire (annuaire) pour une application de l'organisation.",
				tenantIdPlaceholder: 'ex. 11111111-1111-1111-1111-111111111111',
				appFolderUnavailable:
					"Le mode Dossier d'application n'est pas disponible pour les comptes professionnels ou scolaires.",
				reconnectRequired: ' Cette modification nécessite une reconnexion.',
			},
			accessMode: {
				name: "Mode d'accès OneDrive",
				appFolder: "Dossier d'application (Recommandé)",
				fullAccess: 'Accès complet (Avancé)',
				appFolderDesc:
					"Dossier d'application sécurisé et isolé dans OneDrive. Aucune configuration nécessaire.",
				fullAccessDesc:
					"Synchroniser vers n'importe quel dossier, partager avec d'autres. Nécessite plus de permissions.",
				reconnectRequired: ' Changer de mode peut nécessiter une ré-authentification.',
			},
			connectionStatus: {
				name: 'État de la connexion',
				connectedAs: 'Connecté en tant que: {{displayName}} ({{userPrincipalName}})',
				connectedAccountUnknown: 'Connecté (nom du compte indisponible)',
				notConnected: 'Non connecté',
				connect: 'Connecter à OneDrive',
				disconnect: 'Déconnecter',
				connectSuccess: 'Connecté avec succès à OneDrive',
				disconnectSuccess: 'Déconnecté de OneDrive',
				connectFailed: 'Échec de la connexion: {{message}}',
				unknownError: 'Erreur inconnue',
			},
		},
		syncFolder: {
			heading: 'Dossier de synchronisation',
			remoteFolder: 'Dossier distant',
			notSelected: '(non sélectionné)',
			sharedFolder: '{{path}} (dossier partagé)',
			browse: 'Parcourir...',
			connectFirst:
				"Connectez-vous d'abord à OneDrive, puis sélectionnez un dossier de synchronisation.",
			vaultSubfolder: 'Sous-dossier du coffre',
			vaultSubfolderDesc:
				'Actuel: {{path}}. Utilisez un sous-dossier pour isoler ce coffre des autres.',
			appFolderRoot: "/Apps/ObsidianOneDrive/ (racine du dossier d'application)",
			appFolderLabel: "Dossier d'application",
			useAppFolderRoot: "Utiliser la racine du dossier d'application",
		},
		sync: {
			heading: 'Configuration de la synchronisation',
			automaticInterval: {
				name: 'Intervalle de synchronisation automatique',
				desc: "Définir à 0 pour synchronisation manuelle uniquement (recommandé pour l'autonomie de la batterie)",
				currentValue: 'Actuellement : toutes les {{minutes}} minutes.',
				currentDisabled: 'Actuellement : synchronisation manuelle uniquement.',
				resetTooltip: 'Réinitialiser par défaut',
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
				name: 'Délai de synchronisation au démarrage',
				desc: "Délai avant la première synchronisation après le démarrage d'Obsidian (0 = désactivé)",
				disabled: 'Désactivé',
				oneSecond: '1 seconde',
				tenSeconds: '10 secondes (recommandé)',
				thirtySeconds: '30 secondes',
			},
			conflictResolution: {
				name: 'Résolution des conflits',
				desc: 'Comment gérer les fichiers modifiés à la fois localement et à distance',
				lastWriteWins: 'Dernière écriture gagne',
				createDuplicate: 'Créer un duplicata',
				manual: 'Manuel (examiner les conflits avec diff)',
			},
			notificationLevel: {
				name: 'Notifications',
				desc: 'Contrôle les notifications de synchronisation affichées. « Toutes » affiche les messages de progression et de succès. « Erreurs uniquement » supprime les messages informatifs — idéal lors de la synchronisation à chaque modification de fichier.',
				all: 'Toutes les notifications',
				errors: 'Erreurs et conflits uniquement',
				off: 'Désactivé',
			},
			appSettings: {
				name: "Synchroniser les paramètres de l'application",
				desc: "Synchroniser {{configDir}}/app.json, {{configDir}}/appearance.json, et {{configDir}}/hotkeys.json pour maintenir l'apparence et les raccourcis cohérents entre les appareils.",
			},
			plugins: {
				name: 'Synchroniser les plugins',
				desc: 'Synchroniser {{configDir}}/community-plugins.json, {{configDir}}/core-plugins.json, les manifestes de plugins et les binaires de plugins (main.js, styles.css).',
			},
			pluginData: {
				name: 'Synchroniser les données des plugins',
				desc: 'Synchronise également le fichier de paramètres data.json de chaque plugin. Les données propres à OneDrive Sync restent sur l’appareil. Avertissement : les données des plugins peuvent être propres à l’appareil et provoquer des conflits ; activez cette option seulement si vous comprenez le comportement de synchronisation du plugin.',
			},
			cssSnippets: {
				name: 'Synchroniser les extraits CSS',
				desc: 'Synchroniser les extraits CSS depuis {{configDir}}/snippets/ pour maintenir les styles personnalisés cohérents entre les appareils.',
			},
			bookmarks: {
				name: 'Synchroniser les marque-pages',
				desc: 'Synchroniser {{configDir}}/bookmarks.json pour maintenir les marque-pages cohérents entre les appareils.',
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
				name: 'État de la synchronisation',
				desc: 'État: {{status}} · Dernière synchronisation: {{lastSync}} · Progression: {{progress}} · Conflits: {{conflicts}}',
				notSyncedYet: 'Pas encore synchronisé',
				starting: 'Démarrage...',
				noProgress: '—',
				conflictsPending: '{{count}} en attente',
				noConflicts: 'Aucun',
				syncNow: 'Synchroniser maintenant',
				connectTooltip: "Connectez-vous d'abord à OneDrive",
				selectFolderTooltip: "Sélectionnez d'abord un dossier de synchronisation",
				syncing: 'Synchronisation',
				idle: 'Inactif',
				error: 'Erreur',
				disconnected: 'Déconnecté',
			},
		},
		advanced: {
			deviceCodeFallback: {
				name: 'Utiliser la connexion par code d’appareil',
				desc: 'Utilise un code d’appareil au lieu du navigateur. Certaines organisations bloquent cette méthode.',
			},
			heading: 'Avancé',
			logLevel: {
				name: 'Niveau de journalisation',
				desc: 'Contrôle le niveau de détail écrit dans la console et le fichier journal du coffre',
				off: 'Désactivé',
				error: 'Erreur',
				warn: 'Avertissement',
				info: 'Info',
				debug: 'Débogage',
			},
			largeDeleteThreshold: {
				name: "Seuil d'avertissement de suppression massive",
				desc: 'Pause et demande avant une synchronisation qui supprimerait ce nombre de fichiers. Aide à détecter les suppressions distantes non prévues ou les suppressions locales accidentelles. Définir à 0 pour désactiver.',
				placeholder: '25',
			},
			remotePath: {
				name: 'Chemin distant',
				desc: "Les fichiers sont synchronisés vers un dossier d'application dédié dans OneDrive/Apps/",
			},
			resetSyncToken: {
				name: 'Réinitialiser le jeton de synchronisation',
				desc: 'Forcer une relecture complète depuis OneDrive lors de la prochaine synchronisation. Utilisez si des fichiers semblent manquants ou obsolètes.',
				button: 'Réinitialiser le jeton de synchronisation',
			},
			reconcileFromCloud: {
				name: 'Réconcilier depuis le cloud',
				desc: "Traiter le cloud comme autoritaire. Supprime les fichiers locaux qui n'existent plus dans OneDrive et télécharge ce qui manque. Utilisez quand Réinitialiser le Jeton de Synchronisation n'a pas nettoyé les fichiers locaux obsolètes. Les modifications prévues nécessitent une confirmation.",
				button: 'Réconcilier depuis le cloud',
			},
			reconcileToCloud: {
				name: 'Force upload local to cloud',
				desc: 'Treat the local vault as authoritative. Uploads local files that differ from OneDrive and deletes remote files that no longer exist locally. Use to recover from cloud-side corruption or a bad sync. Planned changes require confirmation.',
				button: 'Force upload local to cloud',
			},
			customClientId: {
				toggleName: 'Utiliser un ID client personnalisé',
				toggleDesc: 'Utilisez votre propre inscription d’application Azure AD.',
				name: 'ID client personnalisé',
				desc: "Facultatif : ID d'application (client) Azure AD. Laissez vide pour utiliser la valeur par défaut.",
				requiredNote: ' Requis pour les comptes professionnels ou scolaires.',
				helpLink: "Guide de configuration d'ID client personnalisé",
			},
		},
		experimental: {
			heading: 'Expérimental',
			description:
				'Ces paramètres peuvent améliorer les performances mais ne sont pas entièrement testés. Utilisez à vos risques et périls.',
			skipFolderChecks: {
				name: "Ignorer les vérifications d'existence des dossiers",
				desc: "Ignorer les appels API pour vérifier que les dossiers existent avant le téléversement. OneDrive crée automatiquement les dossiers parents, donc c'est généralement sûr et plus rapide.",
			},
			maxConcurrentOperations: {
				name: "Maximum d'opérations simultanées",
				desc: "Nombre maximum d'opérations de téléversement/téléchargement en parallèle. Des valeurs plus élevées peuvent accélérer les grandes synchronisations mais pourraient atteindre les limites de taux.",
				placeholder: '4',
			},
			useAtomicMoves: {
				name: 'Utiliser les déplacements atomiques',
				desc: "Utiliser l'API de déplacement native de OneDrive pour renommer/déplacer les fichiers au lieu de supprimer + re-téléverser. Plus efficace et évite les fichiers en double si l'état de synchronisation est perdu.",
			},
			pullOnlyMode: {
				name: 'Mode lecture seule (téléchargement uniquement)',
				desc: 'Télécharger uniquement les modifications distantes depuis OneDrive. Les modifications locales ne seront pas téléversées. Utile pour les coffres en lecture seule ou la récupération de sauvegarde. Lorsque désactivé, les modifications locales seront synchronisées au prochain cycle.',
			},
		},
	},
} as const;
