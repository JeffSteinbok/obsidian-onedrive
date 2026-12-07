export const pt = {
	commands: {
		syncNow: 'Sincronizar agora',
		connect: 'Conectar ao OneDrive',
		disconnect: 'Desconectar do OneDrive',
		forceFullSync: 'Forçar sincronização completa (reconstruir o estado da sincronização)',
		reconcileFromCloud: 'Reconciliar da nuvem (recuperação baseada na nuvem)',
		reconcileToCloud: 'Force upload local to cloud (overwrite everything on OneDrive)',
		showConflicts: 'Mostrar conflitos de sincronização',
		devCreateTestConflict: 'DEV: Criar conflito de teste (para testar a interface de conflitos)',
	},
	ribbon: {
		syncNow: 'OneDrive: Sincronizar agora',
	},
	progress: {
		files: '{{completed}}/{{total}} arquivos',
		syncing: 'Sincronizando',
		reconciling: 'Reconciliando',
		starting: 'iniciando...',
		fetchingRemoteChanges: 'buscando alterações remotas...',
		planning: 'planejando...',
		listingCloud: 'listando nuvem...',
		advancingDeltaCursor: 'avançando cursor delta...',
		notice: '{{label}}: {{progress}}',
		noticeWithEllipsis: '{{label}}: {{progress}}...',
	},
	statusBar: {
		syncingWithProgress: 'Sincronizando: {{progress}}',
		syncing: 'Sincronizando...',
		syncError: 'Erro de sincronização',
		notConnected: 'Não conectado',
		conflict: '{{count}} conflito',
		conflicts: '{{count}} conflitos',
		notSyncedYet: 'Ainda não sincronizado',
		syncedJustNow: 'Sincronizado agora',
		syncedMinutesAgo: 'Sincronizado há {{minutes}}m',
		syncedHoursAgo: 'Sincronizado há {{hours}}h',
		syncedDaysAgo: 'Sincronizado há {{days}}d',
		tooltipLastSynced: 'OneDrive: Última sincronização às {{time}}',
		tooltipReady: 'OneDrive: Pronto para sincronizar',
		tooltipSyncing: 'OneDrive: Sincronizando arquivos...',
		tooltipError:
			'OneDrive: erro de sincronização. Se o registro estiver ativado, consulte a pasta {{folder}} no seu cofre.',
		tooltipDisconnected: 'OneDrive: Não conectado. Conecte nas configurações.',
		tooltipDefault: 'OneDrive',
	},
	mobileProgress: {
		withProgress: 'Sincronização OneDrive: {{progress}}',
		inProgress: 'Sincronização OneDrive em andamento...',
	},
	notices: {
		common: {
			unknownError: 'Erro desconhecido',
		},
		auth: {
			expired: 'Autenticação do OneDrive expirou. Por favor, reconecte.',
			clientInitFailed: 'Falha ao inicializar cliente OneDrive. Por favor, reconecte.',
			connectSuccess: 'Conectado com sucesso ao OneDrive',
			connectFailed: 'Falha ao conectar ao OneDrive: {{message}}',
			disconnectSuccess: 'Desconectado do OneDrive',
			customClientIdRequired:
				'Contas de trabalho ou escola exigem um ID de cliente personalizado. Consulte a documentação de configuração para registrar seu próprio aplicativo.',
			tenantIdRequired: 'Um ID de locatário é necessário para o tipo de conta locatário.',
			reconnectRequiredIdentityChanged:
				'Configurações da conta alteradas. Por favor, reconecte-se ao OneDrive.',
			accessModeSwitchedToFullAccess:
				'O modo Pasta do aplicativo não está disponível para contas de trabalho ou escola. O modo de acesso foi alterado para Acesso completo.',
			deviceCodeRequestFailed: 'Não foi possível solicitar o código do dispositivo: {{message}}',
			deviceCodeAuthenticationFailed: 'Falha na autenticação: {{message}}',
			authorizationDeclined: 'O usuário recusou a autorização',
			deviceCodeExpired: 'O código do dispositivo expirou. Tente novamente.',
			deviceCodeNetworkErrors:
				'Ocorreram erros de rede repetidos durante a autenticação. Verifique sua conexão e tente novamente.',
			deviceCodeCancelled: 'Autenticação cancelada',
			entra: {
				conditionalAccessBlocked:
					'A política da sua organização bloqueia este método de login. Contate seu administrador ou tente outro dispositivo.',
				appNotAuthorized:
					'Este aplicativo ainda não foi aprovado em sua organização. Peça a um administrador para aprovar o registro do aplicativo.',
				accountTypeMismatch:
					'A conta conectada não corresponde ao tipo de conta configurado. Verifique o tipo de conta nas configurações.',
			},
		},
		sync: {
			stateCleared: 'Estado de sincronização limpo. Executando sincronização completa...',
			notConnected: 'Não conectado ao OneDrive. Por favor, conecte nas configurações.',
			selectFolderFirst:
				'Por favor, selecione uma pasta de sincronização nas configurações primeiro.',
			engineNotInitialized: 'Motor de sincronização não inicializado. Por favor, reconecte.',
			initializing: 'A sincronização ainda está inicializando. Tente novamente em instantes.',
			alreadyInProgress: 'Sincronização já em andamento',
			resolveConflictsBeforeAccessModeChange:
				'Resolva os conflitos de sincronização pendentes antes de alterar o modo de acesso.',
			failed: 'Sincronização falhou: {{message}}',
			folderSet: 'Pasta de sincronização definida como: {{path}}',
			folderSetShared: 'Pasta de sincronização definida como: {{path}} (compartilhada)',
			reset:
				'Sincronização reiniciada. Cursores delta, estados de arquivos e última sincronização limpos. A próxima sincronização vai reler do OneDrive e reconciliar arquivos locais.',
			disabledAfterLargeDelete:
				'Sincronização OneDrive: desabilitada. Investigue as exclusões, depois reative o plugin.',
			cancelledAfterLargeDelete:
				'Sincronização OneDrive: cancelada. As exclusões pendentes não foram aplicadas.',
			noFilesToSync:
				'Sincronização OneDrive: Sem arquivos para sincronizar. Edite ou crie arquivos primeiro.',
			deviceTypeSyncHint:
				'Dica: "Sincronizar configurações do app" e "Sincronizar plugins" estão desativados por padrão. Ative-os apenas entre tipos de dispositivo semelhantes (desktop↔desktop ou celular↔celular), caso contrário atalhos/layout/plugins podem entrar em conflito.',
			file: 'arquivo',
			files: 'arquivos',
			conflict: 'conflito',
			conflicts: 'conflitos',
			conflictsNeedResolution:
				'Sincronização OneDrive: {{syncedCount}} {{fileLabel}} sincronizados, {{conflictCount}} {{conflictLabel}} precisam de resolução',
			completedWithDeferred:
				'OneDrive sync: {{syncedCount}} {{fileLabel}} synced; {{retryCount}} {{retryLabel}} will retry automatically ({{lockedCount}} locked/deferred)',
			folderChangesFailed:
				'Sincronização OneDrive: não foi possível aplicar {{count}} alteração(ões) de pasta no OneDrive. Ative o log de depuração para ver os detalhes.',
			engineFailed: 'Sincronização OneDrive falhou: {{message}}',
		},
		reconcile: {
			notConnected: 'Reconciliar da nuvem: não conectado ao OneDrive.',
			selectFolderFirst:
				'Reconciliar da nuvem: selecione uma pasta de sincronização nas configurações primeiro.',
			engineNotInitialized: 'Reconciliar da nuvem: motor de sincronização não inicializado.',
			alreadyInProgress: 'Reconciliar da nuvem: uma sincronização já está em andamento.',
			listing: 'Reconciliar da nuvem: listando OneDrive...',
			cancelled: 'Reconciliação da nuvem cancelada.',
			alreadyInSync: 'Reconciliar da nuvem: já está sincronizado.',
			complete:
				'Reconciliação da nuvem completa: {{downloaded}} baixados, {{deleted}} excluídos, {{refreshed}} atualizados.',
			failed: 'Reconciliação da nuvem falhou: {{message}}',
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
			noFileFound: 'OneDrive DEV: Nenhum arquivo encontrado para criar um conflito de teste',
			createdTestConflict: 'OneDrive DEV: Conflito de teste criado para "{{path}}"',
		},
	},
	folderBrowser: {
		title: 'Selecionar pasta do OneDrive',
		selectCurrent: 'Selecionar "/{{path}}"',
		selectRoot: 'Selecionar todo o {{label}} (raiz)',
		useThisFolder: 'Usar esta pasta',
		loading: 'Carregando pastas...',
		noSubfolders: 'Sem subpastas',
		shared: 'compartilhada',
		item: '{{count}} item',
		items: '{{count}} itens',
		loadError: 'Erro ao carregar pastas: {{message}}',
		unknownError: 'Erro desconhecido',
	},
	rootFolderWarning: {
		title: 'Sincronizar todo o seu OneDrive?',
		body: 'Você selecionou a raiz do OneDrive. Todos os arquivos da sua unidade serão sincronizados neste cofre, e arquivos excluídos em um lugar serão excluídos no outro.',
		hint: 'Normalmente isso não é o desejado. Considere selecionar uma subpasta dedicada.',
		cancel: 'Cancelar',
		confirm: 'Sincronizar unidade inteira',
	},
	authModal: {
		title: 'Conectar ao OneDrive',
		instructions: 'Para conectar sua conta OneDrive, siga estes passos:',
		openLinkStep: 'Abra este link no seu navegador: {{verificationUri}}',
		enterCodePrefix: 'Digite este código: ',
		signInStep: 'Entre com sua conta Microsoft',
		grantPermissionsStep: 'Conceda permissões quando solicitado',
		returnStep: 'Retorne aqui e clique em "Completei a autenticação"',
		verificationUrl: 'URL de verificação',
		copyUrl: 'Copiar URL',
		copied: 'Copiado!',
		userCode: 'Código do usuário',
		copyCode: 'Copiar código',
		openInBrowser: 'Abrir no navegador',
		cancel: 'Cancelar',
		completed: 'Completei a autenticação',
	},
	conflictView: {
		title: 'Conflitos de sincronização',
		titleWithCount: 'Conflitos de sincronização ({{count}})',
		empty: 'Nenhum conflito para resolver.',
		subtitleFile: '{{count}} arquivo com conflitos',
		subtitleFiles: '{{count}} arquivos com conflitos',
		acceptAllCurrent: 'Aceitar todos os atuais',
		acceptAllIncoming: 'Aceitar todos os recebidos',
		currentLabel: 'Atual (local)',
		incomingLabel: 'Recebido (remoto)',
		modified: 'Modificado: {{time}}',
		size: 'Tamanho: {{size}}',
		binaryDiffUnavailable: 'Arquivo binário — diff não disponível',
		acceptCurrent: 'Aceitar alteração atual',
		acceptIncoming: 'Aceitar alteração recebida',
		acceptBoth: 'Aceitar ambas as alterações',
		unchangedLines: '... {{count}} linhas inalteradas ...',
		resolveError: 'Não foi possível concluir a resolução de conflitos.',
		diffLoadError: 'Não foi possível carregar o diff',
	},
	largeDeleteModal: {
		title: 'Sincronização OneDrive: exclusão em massa detectada',
		summaryFile:
			'Esta sincronização excluiria {{total}} arquivo (limite: {{threshold}}). Revise antes de continuar — isso pode indicar uma alteração remota não intencional ou exclusão local acidental.',
		summaryFiles:
			'Esta sincronização excluiria {{total}} arquivos (limite: {{threshold}}). Revise antes de continuar — isso pode indicar uma alteração remota não intencional ou exclusão local acidental.',
		localDeletesFile:
			'{{count}} arquivo seria removido deste cofre (causado por alterações remotas)',
		localDeletesFiles:
			'{{count}} arquivos seriam removidos deste cofre (causados por alterações remotas)',
		remoteDeletesFile:
			'{{count}} arquivo seria removido do OneDrive (causado por exclusões locais)',
		remoteDeletesFiles:
			'{{count}} arquivos seriam removidos do OneDrive (causados por exclusões locais)',
		hint: 'Se você cancelar ou desabilitar, o cursor delta é preservado para que o mesmo plano seja re-verificado na próxima sincronização. Nada foi excluído ainda.',
		cancelSync: 'Cancelar sincronização',
		disablePlugin: 'Desabilitar plugin',
		proceed: 'Prosseguir (apenas esta sincronização)',
		remainingSample: '... e mais {{count}}.',
		remainingSamples: '... e mais {{count}}.',
	},
	settings: {
		auth: {
			heading: 'Autenticação',
			accountType: {
				name: 'Tipo de conta',
				desc: 'Escolha com qual tipo de conta Microsoft você está se conectando.',
				personal: 'Pessoal (conta Microsoft)',
				workSchool: 'Trabalho ou escola (qualquer organização)',
				tenant: 'Trabalho ou escola (organização específica)',
				tenantIdName: 'ID do locatário',
				tenantIdDesc: 'O ID do locatário (diretório) do Entra ID para autenticação.',
				tenantIdPlaceholder: 'ex. 11111111-1111-1111-1111-111111111111',
				appFolderUnavailable:
					'O modo Pasta do aplicativo não está disponível para contas de trabalho ou escola.',
				reconnectRequired: ' Esta alteração requer reconexão.',
			},
			accessMode: {
				name: 'Modo de acesso OneDrive',
				appFolder: 'Pasta do aplicativo (Recomendado)',
				fullAccess: 'Acesso completo (Avançado)',
				appFolderDesc:
					'Pasta de aplicativo segura e isolada no OneDrive. Sem configuração necessária.',
				fullAccessDesc:
					'Sincronizar para qualquer pasta, compartilhar com outros. Requer mais permissões.',
				reconnectRequired: ' Mudar modos pode exigir re-autenticação.',
			},
			connectionStatus: {
				name: 'Status da conexão',
				connectedAs: 'Conectado como: {{displayName}} ({{userPrincipalName}})',
				connectedAccountUnknown: 'Conectado (nome da conta indisponível)',
				notConnected: 'Não conectado',
				connect: 'Conectar ao OneDrive',
				disconnect: 'Desconectar',
				connectSuccess: 'Conectado com sucesso ao OneDrive',
				disconnectSuccess: 'Desconectado do OneDrive',
				connectFailed: 'Falha ao conectar: {{message}}',
				unknownError: 'Erro desconhecido',
			},
		},
		syncFolder: {
			heading: 'Pasta de sincronização',
			remoteFolder: 'Pasta remota',
			notSelected: '(não selecionada)',
			sharedFolder: '{{path}} (pasta compartilhada)',
			browse: 'Procurar...',
			connectFirst: 'Conecte ao OneDrive primeiro, depois selecione uma pasta de sincronização.',
			vaultSubfolder: 'Subpasta do cofre',
			vaultSubfolderDesc: 'Atual: {{path}}. Use uma subpasta para isolar este cofre de outros.',
			appFolderRoot: '/Apps/ObsidianOneDrive/ (raiz da pasta do aplicativo)',
			appFolderLabel: 'Pasta do aplicativo',
			useAppFolderRoot: 'Usar raiz da pasta do aplicativo',
		},
		sync: {
			heading: 'Configuração de sincronização',
			automaticInterval: {
				name: 'Intervalo de sincronização automática',
				desc: 'Defina como 0 para sincronização manual apenas (recomendado para duração da bateria)',
				currentValue: 'Atual: a cada {{minutes}} minutos.',
				currentDisabled: 'Atual: apenas sincronização manual.',
				resetTooltip: 'Redefinir para padrão',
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
				name: 'Atraso de sincronização na inicialização',
				desc: 'Atraso antes da primeira sincronização após o Obsidian iniciar (0 = desabilitado)',
				disabled: 'Desabilitado',
				oneSecond: '1 segundo',
				tenSeconds: '10 segundos (recomendado)',
				thirtySeconds: '30 segundos',
			},
			conflictResolution: {
				name: 'Resolução de conflitos',
				desc: 'Como lidar com arquivos modificados tanto localmente quanto remotamente',
				lastWriteWins: 'Última escrita vence',
				createDuplicate: 'Criar duplicata',
				manual: 'Manual (revisar conflitos com diff)',
			},
			notificationLevel: {
				name: 'Notificações',
				desc: 'Controla quais notificações de sincronização são exibidas. "Todas" mostra mensagens de progresso e sucesso. "Apenas erros" suprime notificações informativas — ideal ao sincronizar a cada alteração de arquivo.',
				all: 'Todas as notificações',
				errors: 'Apenas erros e conflitos',
				off: 'Desativado',
			},
			appSettings: {
				name: 'Sincronizar configurações do aplicativo',
				desc: 'Sincronizar {{configDir}}/app.json, {{configDir}}/appearance.json e {{configDir}}/hotkeys.json para manter aparência e atalhos consistentes entre dispositivos.',
			},
			plugins: {
				name: 'Sincronizar plugins',
				desc: 'Sincronizar {{configDir}}/community-plugins.json, {{configDir}}/core-plugins.json, manifestos de plugins e binários de plugins (main.js, styles.css).',
			},
			pluginData: {
				name: 'Sincronizar dados dos plugins',
				desc: 'Também sincroniza o arquivo de configurações data.json de cada plugin. Os dados do OneDrive Sync permanecem no dispositivo. Aviso: os dados dos plugins podem ser específicos do dispositivo e causar conflitos; ative apenas se entender o comportamento de sincronização do plugin.',
			},
			cssSnippets: {
				name: 'Sincronizar snippets CSS',
				desc: 'Sincronizar snippets CSS de {{configDir}}/snippets/ para manter estilos personalizados consistentes entre dispositivos.',
			},
			bookmarks: {
				name: 'Sincronizar marcadores',
				desc: 'Sincronizar {{configDir}}/bookmarks.json para manter os marcadores consistentes entre dispositivos.',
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
				name: 'Status da sincronização',
				desc: 'Status: {{status}} · Última sincronização: {{lastSync}} · Progresso: {{progress}} · Conflitos: {{conflicts}}',
				notSyncedYet: 'Ainda não sincronizado',
				starting: 'Iniciando...',
				noProgress: '—',
				conflictsPending: '{{count}} pendentes',
				noConflicts: 'Nenhum',
				syncNow: 'Sincronizar agora',
				connectTooltip: 'Conecte ao OneDrive primeiro',
				selectFolderTooltip: 'Selecione uma pasta de sincronização primeiro',
				syncing: 'Sincronizando',
				idle: 'Ocioso',
				error: 'Erro',
				disconnected: 'Desconectado',
			},
		},
		advanced: {
			heading: 'Avançado',
			logLevel: {
				name: 'Nível de log',
				desc: 'Controla quanta informação é escrita no console e arquivo de log do cofre',
				off: 'Desligado',
				error: 'Erro',
				warn: 'Aviso',
				info: 'Info',
				debug: 'Debug',
			},
			largeDeleteThreshold: {
				name: 'Limite de aviso de exclusão em massa',
				desc: 'Pausar e perguntar antes de uma sincronização que excluiria esta quantidade de arquivos. Ajuda a detectar exclusões remotas não intencionais ou exclusões locais acidentais. Defina como 0 para desabilitar.',
				placeholder: '25',
			},
			remotePath: {
				name: 'Caminho remoto',
				desc: 'Arquivos sincronizam para uma pasta de aplicativo dedicada em OneDrive/Apps/',
			},
			resetSyncToken: {
				name: 'Redefinir token de sincronização',
				desc: 'Forçar uma releitura completa do OneDrive na próxima sincronização. Use se arquivos parecem estar faltando ou desatualizados.',
				button: 'Redefinir token de sincronização',
			},
			reconcileFromCloud: {
				name: 'Reconciliar da nuvem',
				desc: 'Tratar a nuvem como autoritativa. Exclui arquivos locais que não existem mais no OneDrive e baixa o que está faltando. Use quando Redefinir Token de Sincronização não limpou arquivos locais obsoletos. As alterações previstas exigem confirmação.',
				button: 'Reconciliar da nuvem',
			},
			reconcileToCloud: {
				name: 'Force upload local to cloud',
				desc: 'Treat the local vault as authoritative. Uploads local files that differ from OneDrive and deletes remote files that no longer exist locally. Use to recover from cloud-side corruption or a bad sync. Planned changes require confirmation.',
				button: 'Force upload local to cloud',
			},
			customClientId: {
				toggleName: 'Usar ID de cliente personalizado',
				toggleDesc:
					'Use seu próprio registro de aplicativo Azure AD. Veja o README para instruções de configuração.',
				name: 'ID de cliente personalizado',
				desc: 'Seu ID de Aplicativo (cliente) Azure AD',
				helpPrefix: 'Veja ',
				requiredNote: ' Necessário para contas de trabalho ou escola.',
				helpLink: 'Guia de configuração de ID de cliente personalizado',
				helpSuffix: ' no README.',
			},
		},
		experimental: {
			heading: 'Experimental',
			description:
				'Estas configurações podem melhorar o desempenho, mas não estão totalmente testadas. Use por sua conta e risco.',
			skipFolderChecks: {
				name: 'Pular verificações de existência de pastas',
				desc: 'Pular chamadas de API para verificar se pastas existem antes de enviar. OneDrive cria pastas pai automaticamente, então isso geralmente é seguro e mais rápido.',
			},
			maxConcurrentOperations: {
				name: 'Máximo de operações simultâneas',
				desc: 'Número máximo de operações de upload/download em paralelo. Valores mais altos podem acelerar sincronizações grandes, mas podem atingir limites de taxa.',
				placeholder: '4',
			},
			useAtomicMoves: {
				name: 'Usar movimentos atômicos',
				desc: 'Usar a API de movimento nativa do OneDrive para renomear/mover arquivos em vez de excluir + re-enviar. Mais eficiente e evita arquivos duplicados se o estado de sincronização for perdido.',
			},
			pullOnlyMode: {
				name: 'Modo somente leitura (apenas download)',
				desc: 'Baixar apenas alterações remotas do OneDrive. Edições locais não serão enviadas. Útil para vaults somente leitura ou recuperação de backup. Quando desabilitado, alterações locais serão sincronizadas no próximo ciclo.',
			},
		},
	},
} as const;
