const GRID_SIZE = 40;
const GRID_WIDTH = Math.floor(window.innerWidth / GRID_SIZE);
const GRID_HEIGHT = Math.floor(window.innerHeight / GRID_SIZE);
const gameGrid = document.getElementById("game-grid");
const scoreDisplay = document.getElementById("score");
const battleScreen = document.getElementById("battle-screen");
const battleLog = document.getElementById("battle-log");
const movesContainer = document.getElementById("moves-container");
let playerCol = Math.floor(GRID_WIDTH / 2);
let playerRow = Math.floor(GRID_HEIGHT / 2);
let score = 0;
let inBattle = false;
let battleState = {};
let gridEntities = [];
const moves = [
    { name: "Claw Slash", power: 40, accuracy: 0.9 },
    { name: "Roar", power: 30, accuracy: 1 },
    { name: "Charge", power: 50, accuracy: 0.75 },
    { name: "Bite", power: 45, accuracy: 0.85 },
];
const animalTypes = ["elephant", "hippo", "zebra"];
const animalEmojis = { elephant: "🐘", hippo: "🦛", zebra: "🦓", lion: "🦁" };
class GridEntity {
    constructor(col, row, type) {
        this.col = col;
        this.row = row;
        this.type = type;
        this.hp = 50;
        this.maxHp = 50;
        this.element = document.createElement("div");
        this.element.className = "grid-entity";
        this.element.setAttribute("data-type", type);
        this.render();
    }
    render() {
        this.element.style.left = this.col * GRID_SIZE + "px";
        this.element.style.top = this.row * GRID_SIZE + "px";
        this.element.textContent = animalEmojis[this.type] || "?";
        gameGrid.appendChild(this.element);
    }
    remove() {
        this.element.remove();
        gridEntities = gridEntities.filter((e) => e !== this);
    }
}
function spawnEntities() {
    gridEntities = [];
    for (let i = 0; i < 12; i++) {
        let col, row;
        do {
            col = Math.floor(Math.random() * GRID_WIDTH);
            row = Math.floor(Math.random() * GRID_HEIGHT);
        } while (
            (col === playerCol && row === playerRow) ||
            gridEntities.some((e) => e.col === col && e.row === row)
        );
        const type =
            animalTypes[Math.floor(Math.random() * animalTypes.length)];
        gridEntities.push(new GridEntity(col, row, type));
    }
}
function movePlayer(dCol, dRow) {
    if (inBattle) return;
    const newCol = playerCol + dCol;
    const newRow = playerRow + dRow;
    if (
        newCol < 0 ||
        newCol >= GRID_WIDTH ||
        newRow < 0 ||
        newRow >= GRID_HEIGHT
    )
        return;
    playerCol = newCol;
    playerRow = newRow;
    renderPlayer();
    checkEncounter();
}
function renderPlayer() {
    const playerEl = document.getElementById("player");
    if (playerEl) playerEl.remove();
    const div = document.createElement("div");
    div.id = "player";
    div.className = "grid-entity player";
    div.style.left = playerCol * GRID_SIZE + "px";
    div.style.top = playerRow * GRID_SIZE + "px";
    div.textContent = "🦁";
    gameGrid.appendChild(div);
}
function checkEncounter() {
    const encountered = gridEntities.find(
        (e) => e.col === playerCol && e.row === playerRow,
    );
    if (encountered) {
        startBattle(encountered);
    }
}
function startBattle(enemy) {
    inBattle = true;
    battleState = {
        playerHp: 100,
        enemyHp: 50,
        playerMaxHp: 100,
        enemyMaxHp: 50,
        playerTurn: true,
        enemy: enemy,
        type: enemy.type,
    };
    updateBattleUI();
    updateBattleIcon(enemy.type);
    battleScreen.classList.remove("hidden");
    battleLog.innerHTML = "<p>A " + enemy.type + " appears!</p>";
    updateMoves();
}
function updateBattleIcon(animalType) {
    const enemyIcon = document.getElementById("enemy-icon");
    const icons = {
        elephant:
            '<ellipse cx="40" cy="30" rx="18" ry="20" fill="#A9A9A9"/><circle cx="30" cy="15" r="4" fill="#1a1a1a"/><circle cx="50" cy="15" r="4" fill="#1a1a1a"/><path d="M 35 30 Q 25 45 20 60" stroke="#8B8B8B" stroke-width="8" fill="none" stroke-linecap="round"/><circle cx="30" cy="65" r="4" fill="#8B8B8B"/><circle cx="50" cy="65" r="4" fill="#8B8B8B"/>',
        hippo: '<ellipse cx="40" cy="25" rx="12" ry="14" fill="#FFB6C1"/><ellipse cx="40" cy="50" rx="20" ry="18" fill="#FFC0CB"/><circle cx="32" cy="65" r="7" fill="#FF69B4"/><circle cx="48" cy="67" r="7" fill="#FF69B4"/><circle cx="36" cy="22" r="3" fill="#000"/><circle cx="44" cy="22" r="3" fill="#000"/><circle cx="40" cy="32" r="2" fill="#FF1493"/>',
        zebra: '<ellipse cx="40" cy="30" rx="14" ry="16" fill="#8B7355"/><ellipse cx="40" cy="52" rx="19" ry="17" fill="#A0826D"/><circle cx="30" cy="68" r="6" fill="#654321"/><circle cx="50" cy="70" r="6" fill="#654321"/><circle cx="34" cy="26" r="3" fill="#000"/><circle cx="46" cy="26" r="3" fill="#000"/><path d="M 40 35 L 38 40 L 42 40" fill="#654321"/>',
    };
    if (icons[animalType]) {
        enemyIcon.innerHTML = icons[animalType];
    }
}
function updateBattleUI() {
    const playerPercent =
        (battleState.playerHp / battleState.playerMaxHp) * 100;
    const enemyPercent = (battleState.enemyHp / battleState.enemyMaxHp) * 100;
    document.getElementById("player-hp").style.width = playerPercent + "%";
    document.getElementById("enemy-hp").style.width = enemyPercent + "%";
}
function updateMoves() {
    Array.from(movesContainer.querySelectorAll(".move-btn")).forEach(
        (btn, i) => {
            btn.textContent = moves[i].name;
            btn.disabled = !battleState.playerTurn;
        },
    );
}
function playerAttack(moveIndex) {
    if (!battleState.playerTurn || !inBattle) return;
    const move = moves[moveIndex];
    battleState.playerTurn = false;
    const hit = Math.random() < move.accuracy;
    if (hit) {
        const damage = Math.floor(Math.random() * 20 + move.power * 0.8);
        battleState.enemyHp = Math.max(0, battleState.enemyHp - damage);
        battleLog.innerHTML +=
            "<p>You used " + move.name + " for " + damage + " damage!</p>";
    } else {
        battleLog.innerHTML += "<p>" + move.name + " missed!</p>";
    }
    updateBattleUI();
    if (battleState.enemyHp <= 0) {
        battleLog.innerHTML += "<p>You won! +50 Score!</p>";
        endBattle(true);
        return;
    }
    setTimeout(enemyAttack, 1000);
}
function enemyAttack() {
    const move = moves[Math.floor(Math.random() * moves.length)];
    const hit = Math.random() < move.accuracy;
    if (hit) {
        const damage = Math.floor(Math.random() * 20 + move.power * 0.8);
        battleState.playerHp = Math.max(0, battleState.playerHp - damage);
        battleLog.innerHTML +=
            "<p>Enemy used " + move.name + " for " + damage + " damage!</p>";
    } else {
        battleLog.innerHTML += "<p>Enemy's " + move.name + " missed!</p>";
    }
    updateBattleUI();
    if (battleState.playerHp <= 0) {
        battleLog.innerHTML += "<p>You lost!</p>";
        endBattle(false);
        return;
    }
    battleState.playerTurn = true;
    updateMoves();
}
function endBattle(playerWon) {
    inBattle = false;
    if (playerWon) {
        score += 50;
        scoreDisplay.textContent = "Score: " + score;
        battleState.enemy.remove();
    }
    setTimeout(() => {
        battleScreen.classList.add("hidden");
    }, 2000);
}
document.addEventListener("keydown", (e) => {
    if (inBattle) return;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        movePlayer(0, -1);
    } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
        movePlayer(0, 1);
    } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        movePlayer(-1, 0);
    } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        movePlayer(1, 0);
    }
});
Array.from(movesContainer.querySelectorAll(".move-btn")).forEach((btn) => {
    btn.addEventListener("click", () => {
        playerAttack(parseInt(btn.getAttribute("data-move")));
    });
});
spawnEntities();
renderPlayer();
