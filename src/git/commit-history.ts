// Histórico local das últimas mensagens de commit geradas por repositório.

export interface CommitHistoryEntry {
	message: string;
	label: string;
	createdAt: number;
}

export interface MementoLike {
	get<T>(key: string, defaultValue?: T): T | undefined;
	update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

const HISTORY_KEY_PREFIX = "codelensAi.commitHistory.";
export const MAX_COMMIT_HISTORY = 10;

export const historyKey = (repoPath: string) => `${HISTORY_KEY_PREFIX}${repoPath.toLowerCase()}`;

/**
 * Adiciona uma nova entrada de histórico de commits ao topo da lista,
 * garantindo que não existam duplicidades pelo mesmo `message` e
 * limitando o tamanho total do histórico conforme especificado.
 *
 * @param {CommitHistoryEntry[]} existing - Array existente com as entradas de histórico de commits.
 * @param {CommitHistoryEntry} entry - Nova entrada de commit a ser adicionada ao topo do histórico.
 * @param {number} [max=MAX_COMMIT_HISTORY] - Número máximo de entradas a serem mantidas no histórico.
 *                                              O valor mínimo permitido é 1.
 * @returns {CommitHistoryEntry[]} Novo array com a entrada adicionada ao início, filtros de duplicatas
 *                                aplicados e truncado até o limite `max`.
 *
 * @example
 * ```typescript
 * const atual: CommitHistoryEntry[] = [
 *   { message: "feat: inicializa projeto", date: "2023-01-01" },
 *   { message: "fix: corrige bug", date: "2023-01-02" }
 * ];
 *
 * const novoCommit: CommitHistoryEntry = {
 *   message: "feat: inicializa projeto", // duplicado
 *   date: "2023-01-03"
 * };
 *
 * const resultado = pushCommitHistory(atual, novoCommit, 10);
 * // resultado: [
 * //   { message: "feat: inicializa projeto", date: "2023-01-03" },
 * //   { message: "fix: corrige bug", date: "2023-01-02" }
 * // ]
 * ```
 */
export function pushCommitHistory(existing: CommitHistoryEntry[], entry: CommitHistoryEntry, max = MAX_COMMIT_HISTORY): CommitHistoryEntry[] {
	const filtered = existing.filter((item) => item.message !== entry.message);
	return [entry, ...filtered].slice(0, Math.max(1, max));
}

/**
 * Recupera o histórico de commits para um repositório específico a partir do estado.
 *
 * Este método busca os dados brutos associados à chave específica do repositório no estado
 * fornecido e valida a integridade estrutural de cada entrada antes de retorná-las.
 *
 * @param state - Instância do estado em que o histórico é armazenado (implementa patterns de Memento/Store).
 * @param repoPath - O caminho relativo ou absoluto do repositório para o qual se deseja obter o histórico.
 *
 * @return Uma lista contendo as entradas do histórico de commits válidas.
 *         Retorna uma lista vazia se não houver dados armazenados ou se todos forem inválidos.
 *
 * @remarks
 * Este função atua como um "sanitizer" dos dados, removendo qualquer item que não atenda
 * aos contratos mínimos de um {@link CommitHistoryEntry} (props: message, label, createdAt).
 *
 * @example
 * ```typescript
 * const history = getCommitHistory(myState, "/path/to/repo");
 * console.log(history[0]?.message); // Exibindo a mensagem do commit mais recente
 * ```
 */
export function getCommitHistory(state: MementoLike, repoPath: string): CommitHistoryEntry[] {
	const raw = state.get<unknown>(historyKey(repoPath));
	if (!Array.isArray(raw)) return [];
	return raw.filter(
		(item): item is CommitHistoryEntry =>
			typeof item === "object" &&
			item !== null &&
			typeof (item as CommitHistoryEntry).message === "string" &&
			typeof (item as CommitHistoryEntry).label === "string" &&
			typeof (item as CommitHistoryEntry).createdAt === "number"
	);
}

/**
 * Salva um novo registro de commit no histórico associado ao repositório.
 *
 * Esta função adiciona uma entrada à lista de commits de um repositório específico,
 * mantendo o histórico em ordem cronológica (mais recente no início). O estado é
 * atualizado de forma assíncrona para refletir a nova entrada.
 *
 * @param state - O estado do Memento que permite operações de atualização persistente.
 * @param repoPath - O caminho absoluto ou relativo para o diretório do repositório Git.
 * @param entry - A entrada de histórico de commit a ser adicionada (contém informações
 *                como hash, mensagem, autor, etc.).
 * @returns Promise que resolve quando o histórico tiver sido atualizado com sucesso.
 * @throws {Error} Se a operação de atualização do estado falhar.
 * @example
 * ```typescript
 * const memento = createMemento();
 * const repoPath = "/caminho/para/repo";
 *
 * const commit: CommitHistoryEntry = {
 *   hash: "abc123",
 *   message: "Add feature X",
 *   author: "João",
 *   timestamp: new Date()
 * };
 *
 * await saveCommitHistory(memento, repoPath, commit);
 * ```
 */
export async function saveCommitHistory(state: MementoLike, repoPath: string, entry: CommitHistoryEntry): Promise<void> {
	const next = pushCommitHistory(getCommitHistory(state, repoPath), entry);
	await state.update(historyKey(repoPath), next);
}
