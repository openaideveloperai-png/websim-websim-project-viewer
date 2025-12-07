// app.js - moved from index.html <script> block
// removed: original inline JS in index.html

// Tombstones for removed helper snippets (keep as markers):
// removed function oldInlineInit() {}

let currentPage = {
    before: null,
    after: null,
    currentUsername: ''
};

let usernames = new Set();
let leakedProjects = new Set();
let blockedUsers = new Set();

// WebsimSocket reference: recreate the lightweight shim if not provided by host
let room;
if (typeof WebsimSocket !== 'undefined') {
    room = new WebsimSocket();
} else {
    // Minimal stub to avoid runtime errors when WebsimSocket is unavailable in local dev
    room = {
        store: {
            async get() { return null; },
            async update() { return; }
        },
        onRecordChanged: null,
        on(event, cb) { /* noop */ }
    };
}

async function loadLeakedProjects() {
    try {
        const data = await room.store.get('leakedProjects');
        if (data) {
            leakedProjects = new Set(data);
        }
    } catch (error) {
        console.error('Error loading leaked projects:', error);
    }
}

async function saveLeakedProjects() {
    try {
        await room.store.update({
            id: 'leakedProjects',
            dependencies: { leakedArray: [...leakedProjects] },
            updateFunction: () => leakedArray
        });
    } catch (error) {
        console.error('Error saving leaked projects:', error);
    }
}

if (room) {
    room.onRecordChanged = async (id) => {
        if (id === 'leakedProjects') {
            const data = await room.store.get('leakedProjects');
            if (data) {
                leakedProjects = new Set(data);
                if (document.getElementById('home-content').style.display === 'block') {
                    await showHome();
                }
            }
        }
    };
}

async function leakProject(projectId) {
    leakedProjects.add(projectId);
    await saveLeakedProjects();
    if (document.getElementById('home-content').style.display === 'block') {
        await showHome();
    }
}

async function unLeakProject(projectId) {
    leakedProjects.delete(projectId);
    await saveLeakedProjects();
    if (document.getElementById('home-content').style.display === 'block') {
        await showHome();
    } else if (document.getElementById('unpublished-content').style.display === 'block') {
        await showUnpublished();
    } else {
        await searchUser();
    }
}

async function fetchUsernames() {
    try {
        const feeds = [
            '/api/v1/feed/trending',
            '/api/v1/feed/multiplayer'
        ];

        const feedPromises = feeds.map(feed =>
            fetch(`${feed}?first=100`)
                .then(res => res.json())
                .then(data => {
                    data.feed.data.forEach(item => {
                        if (item.site?.owner?.username) {
                            usernames.add(item.site.owner.username);
                        }
                    });
                })
                .catch(() => { })
        );

        const alphabet = 'abcdefghijklmnopqrstuvwxyz'.split('');
        const searchPromises = alphabet.map(letter =>
            fetch(`/api/v1/feed/search/${letter}?first=20`)
                .then(res => res.json())
                .then(data => {
                    data.feed.data.forEach(item => {
                        if (item.site?.owner?.username) {
                            usernames.add(item.site.owner.username);
                        }
                    });
                })
                .catch(() => { })
        );

        await Promise.all([...feedPromises, ...searchPromises]);
        console.log(`Loaded ${usernames.size} usernames for suggestions`);
    } catch (error) {
        console.error('Error fetching usernames:', error);
    }
}

async function showHome() {
    document.getElementById('home-content').style.display = 'block';
    document.getElementById('search-content').style.display = 'none';
    document.getElementById('unpublished-content').style.display = 'none';

    const leakedProjectsDiv = document.getElementById('leaked-projects');
    leakedProjectsDiv.innerHTML = '<div class="loading">Loading leaked projects...</div>';

    try {
        const projectPromises = [...leakedProjects].map(async (projectId) => {
            const response = await fetch(`/api/v1/projects/${projectId}`);
            return await response.json();
        });

        const projects = await Promise.all(projectPromises);
        const projectsHTML = projects.map(data => {
            const item = data.project;
            const downloadUrl = `https://${item.id}.c.wbsm.ai`;
            return `
                <div class="project-card">
                    <h3 class="project-title">
                        ${item.title || 'Untitled Project'}
                        <span class="project-status status-leaked">LEAKED</span>
                    </h3>
                    <p class="project-description">${item.description || 'No description'}</p>
                    <div class="project-meta">
                        Created: ${new Date(item.created_at).toLocaleDateString()}
                        <br>
                        Views: ${item.stats.views} • Likes: ${item.stats.likes}
                    </div>
                    <div class="button-group">
                        <button onclick="window.open('https://websim.ai/p/${item.id}', '_blank')">Open</button>
                        <button onclick="downloadProject('https://${item.id}.c.wbsm.ai', '${(item.title || 'project').replace(/'/g, "")}.html')">Download</button>
                        <button onclick="unLeakProject('${item.id}')" style="background: #666;">UnLeak</button>
                    </div>
                </div>
            `;
        }).join('');

        leakedProjectsDiv.innerHTML = projectsHTML || '<p>No leaked projects yet</p>';
    } catch (error) {
        leakedProjectsDiv.innerHTML = `
            <div class="error-message">
                Error loading leaked projects
                <div class="error-details">${error.message}</div>
            </div>
        `;
    }
}

async function showUnpublished() {
    document.getElementById('home-content').style.display = 'none';
    document.getElementById('search-content').style.display = 'none';
    document.getElementById('unpublished-content').style.display = 'block';

    const unpublishedDiv = document.getElementById('unpublished-projects');
    unpublishedDiv.innerHTML = '<div class="loading">Loading unpublished projects...</div>';

    try {
        let unpublishedProjects = [];

        const feeds = [
            '/api/v1/feed/trending',
            '/api/v1/feed/multiplayer'
        ];

        // fetch from main feeds
        for (const feed of feeds) {
            try {
                const response = await fetch(`${feed}?first=100`);
                if (!response.ok) throw new Error(`Feed ${feed} returned ${response.status}`);
                const data = await response.json();

                data.feed.data.forEach(item => {
                    if (item.project && !item.project.posted) {
                        unpublishedProjects.push({
                            project: item.project,
                            project_revision: item.project_revision,
                            site: item.site,
                            updated_at: new Date(item.project.updated_at)
                        });
                    }
                });
            } catch (err) {
                console.warn(`Skipping ${feed}:`, err.message);
            }
        }

        // additionally search public search feeds for each starting letter to collect other users' unpublished projects
        try {
            const alphabet = 'abcdefghijklmnopqrstuvwxyz'.split('');
            const searchPromises = alphabet.map(async letter => {
                try {
                    const resp = await fetch(`/api/v1/feed/search/${letter}?first=50`);
                    if (!resp.ok) return;
                    const d = await resp.json();
                    d.feed.data.forEach(item => {
                        if (item.project && !item.project.posted) {
                            unpublishedProjects.push({
                                project: item.project,
                                project_revision: item.project_revision,
                                site: item.site,
                                updated_at: new Date(item.project.updated_at)
                            });
                        }
                    });
                } catch (e) {
                    // ignore individual letter failures
                }
            });
            await Promise.all(searchPromises);
        } catch (e) {
            console.warn('Search feeds failed:', e.message);
        }

        // include current user's unpublished projects too (best-effort)
        try {
            const user = await window.websim.getUser();
            if (user) {
                const userResponse = await fetch(`/api/v1/users/${user.username}/projects?first=10`);
                if (userResponse.ok) {
                    const userData = await userResponse.json();
                    userData.projects.data.forEach(item => {
                        if (!item.project.posted) {
                            unpublishedProjects.push({
                                project: item.project,
                                project_revision: item.project_revision,
                                site: item.site,
                                updated_at: new Date(item.project.updated_at)
                            });
                        }
                    });
                }
            }
        } catch (err) {
            console.warn('Skipping user projects:', err.message);
        }

        // de-dupe by project id
        const byId = new Map();
        unpublishedProjects.forEach(item => {
            byId.set(item.project.id, item);
        });
        let projectsArray = Array.from(byId.values());

        const oneMonthAgo = new Date();
        oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);

        projectsArray = projectsArray.filter(item => {
            const updatedAt = item.updated_at;
            const hasLikes = (item.project.stats && item.project.stats.likes) ? item.project.stats.likes > 0 : false;
            return updatedAt >= oneMonthAgo || hasLikes;
        });

        projectsArray.sort((a, b) => b.updated_at - a.updated_at);

        const projectsHTML = projectsArray.map(item => {
            return `
                <div class="project-card">
                    <h3 class="project-title">
                        ${item.project.title || 'Untitled Project'}
                        <span class="project-status status-draft">Draft</span>
                        ${leakedProjects.has(item.project.id) ? '<span class="project-status status-leaked">LEAKED</span>' : ''}
                    </h3>
                    <p class="project-description">${item.project.description || 'No description'}</p>
                    <div class="project-meta">
                        Updated: ${item.updated_at.toLocaleDateString()}
                        <br>
                        Created by: @${item.project.created_by?.username || 'unknown'}
                        <br>
                        Views: ${item.project.stats.views} • Likes: ${item.project.stats.likes}
                    </div>
                    <div class="button-group">
                        <button onclick="window.open('https://websim.ai/p/${item.project.id}', '_blank')">Open</button>
                        <button onclick="downloadProject('https://${item.project.id}.c.wbsm.ai', '${(item.project.title || 'project').replace(/'/g, "")}.html')">Download</button>
                        ${leakedProjects.has(item.project.id) ?
                            `<button onclick="unLeakProject('${item.project.id}')" style="background: #666;">UnLeak</button>` :
                            `<button onclick="leakProject('${item.project.id}')">Leak</button>`
                        }
                    </div>
                </div>
            `;
        }).join('');

        unpublishedDiv.innerHTML = projectsHTML || '<p>No unpublished projects found</p>';
    } catch (error) {
        unpublishedDiv.innerHTML = `
            <div class="error-message">
                Error loading unpublished projects
                <div class="error-details">${error.message}</div>
            </div>
        `;
    }
}

async function downloadProject(url, filename) {
    try {
        const response = await fetch(url, {
            headers: {
                'Accept': 'text/html'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const html = await response.text();

        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(downloadUrl);
        }, 100);
    } catch (error) {
        console.error('Error downloading project:', error);
        const projectCard = document.createElement('div');
        projectCard.className = 'error-message';
        projectCard.innerHTML = `
            Error downloading project
            <div class="error-details">${error.message}</div>
        `;
        document.body.appendChild(projectCard);
        setTimeout(() => {
            document.body.removeChild(projectCard);
        }, 3000);
    }
}

function showSuggestions(input) {
    const value = input.value.toLowerCase().trim();
    const suggestionsDiv = document.getElementById('suggestions');
    suggestionsDiv.innerHTML = '';

    if (value.length === 0) {
        suggestionsDiv.style.display = 'none';
        return;
    }

    const matches = Array.from(usernames)
        .filter(u => u.toLowerCase().includes(value))
        .sort((a, b) => {
            const aStarts = a.toLowerCase().startsWith(value);
            const bStarts = b.toLowerCase().startsWith(value);
            if (aStarts && !bStarts) return -1;
            if (!aStarts && bStarts) return 1;
            return a.localeCompare(b);
        })
        .slice(0, 5);

    if (matches.length > 0) {
        suggestionsDiv.style.display = 'block';
        matches.forEach(username => {
            const div = document.createElement('div');
            div.className = 'suggestion-item';
            div.textContent = '@' + username;
            div.onclick = () => {
                input.value = username;
                suggestionsDiv.style.display = 'none';
                searchUser();
            };
            suggestionsDiv.appendChild(div);
        });
    } else {
        suggestionsDiv.style.display = 'none';
    }
}

document.getElementById('username').addEventListener('input', (e) => {
    const input = e.target;
    if (usernames.size === 0) {
        fetchUsernames().then(() => showSuggestions(input));
    } else {
        showSuggestions(input);
    }
});

function loadBlockedUsers() {
    const saved = localStorage.getItem('blockedUsers');
    if (saved) {
        blockedUsers = new Set(JSON.parse(saved));
    }
    updateBlockedUsersList();
}

function saveBlockedUsers() {
    localStorage.setItem('blockedUsers', JSON.stringify([...blockedUsers]));
}

function toggleBlockList() {
    const blockList = document.getElementById('blockList');
    blockList.style.display = blockList.style.display === 'none' ? 'block' : 'none';
}

function addBlockedUser() {
    const input = document.getElementById('blockUsername');
    const username = input.value.trim();

    if (username) {
        blockedUsers.add(username.toLowerCase());
        saveBlockedUsers();
        updateBlockedUsersList();
        input.value = '';
    }
}

function removeBlockedUser(username) {
    blockedUsers.delete(username.toLowerCase());
    saveBlockedUsers();
    updateBlockedUsersList();
}

function updateBlockedUsersList() {
    const list = document.getElementById('blockedUsersList');
    list.innerHTML = [...blockedUsers].map(username => `
        <div class="blocked-user">
            <span>@${username}</span>
            <button onclick="removeBlockedUser('${username}')">Unblock</button>
        </div>
    `).join('') || '<p>No blocked users</p>';
}

async function searchUser() {
    const usernameInput = document.getElementById('username');
    if (!usernameInput) return;

    const username = usernameInput.value.trim();
    if (!username) return;

    if (blockedUsers.has(username.toLowerCase())) {
        const profileDiv = document.getElementById('profile');
        if (profileDiv) {
            profileDiv.innerHTML = '<div class="error-message">This user has been blocked</div>';
            document.getElementById('projects').innerHTML = '';
            document.getElementById('prevPage').disabled = true;
            document.getElementById('nextPage').disabled = true;
        }
        return;
    }

    currentPage.currentUsername = username;

    const homeContent = document.getElementById('home-content');
    const searchContent = document.getElementById('search-content');
    const unpublishedContent = document.getElementById('unpublished-content');
    const profileDiv = document.getElementById('profile');
    const projectsDiv = document.getElementById('projects');

    if (!homeContent || !searchContent || !unpublishedContent || !profileDiv || !projectsDiv) {
        console.error('Required DOM elements not found');
        return;
    }

    homeContent.style.display = 'none';
    searchContent.style.display = 'block';
    unpublishedContent.style.display = 'none';

    profileDiv.innerHTML = '<div class="loading">Loading...</div>';
    projectsDiv.innerHTML = '';

    try {
        const userResponse = await fetch(`/api/v1/users/${username}`);
        if (!userResponse.ok) {
            throw new Error(`HTTP error! status: ${userResponse.status}\nResponse: ${await userResponse.text()}`);
        }
        const userData = await userResponse.json();

        if (!userData.user) {
            profileDiv.innerHTML = '<div class="error-message">User not found</div>';
            return;
        }

        const profileHTML = `
            <div class="profile-header">
                <img class="profile-avatar" src="https://images.websim.ai/avatar/${userData.user.username}" alt="Profile avatar">
                <div class="profile-info">
                    <h1>@${userData.user.username}</h1>
                    <p>${userData.user.description || ''}</p>
                </div>
            </div>
        `;
        profileDiv.innerHTML = profileHTML;

        const projectsResponse = await fetch(`/api/v1/users/${username}/projects?first=10`);
        if (!projectsResponse.ok) {
            throw new Error(`HTTP error! status: ${projectsResponse.status}\nResponse: ${await projectsResponse.text()}`);
        }
        const projectsData = await projectsResponse.json();

        currentPage.before = projectsData.projects.meta.start_cursor;
        currentPage.after = projectsData.projects.meta.end_cursor;

        const prevPageBtn = document.getElementById('prevPage');
        const nextPageBtn = document.getElementById('nextPage');

        if (prevPageBtn) {
            prevPageBtn.disabled = !projectsData.projects.meta.has_previous_page;
        }
        if (nextPageBtn) {
            nextPageBtn.disabled = !projectsData.projects.meta.has_next_page;
        }

        displayProjects(projectsData.projects);

    } catch (error) {
        console.error('Error:', error);
        profileDiv.innerHTML = `
            <div class="error-message">
                Error loading user data
                <div class="error-details">${error.message}</div>
            </div>
        `;
    }
}

function displayProjects(projectsData) {
    const projectsHTML = projectsData.data.map(item => {
        const downloadUrl = `https://${item.project.id}.c.wbsm.ai`;
        const isLeaked = leakedProjects.has(item.project.id);

        return `
            <div class="project-card">
                <h3 class="project-title">
                    ${item.project.title || 'Untitled Project'}
                    <span class="project-status ${item.project.posted ? 'status-published' : 'status-draft'}">
                        ${item.project.posted ? 'Published' : 'Draft'}
                    </span>
                    ${isLeaked ? '<span class="project-status status-leaked">LEAKED</span>' : ''}
                </h3>
                <p class="project-description">${item.project.description || 'No description'}</p>
                <div class="project-meta">
                    Created: ${new Date(item.project.created_at).toLocaleDateString()}
                    <br>
                    Views: ${item.project.stats.views} • Likes: ${item.project.stats.likes}
                </div>
                <div class="button-group">
                    <button onclick="window.open('https://websim.ai/p/${item.project.id}', '_blank')">Open</button>
                    <button onclick="downloadProject('https://${item.project.id}.c.wbsm.ai', '${(item.project.title || 'project').replace(/'/g, "")}.html')">Download</button>
                    ${isLeaked ?
                        `<button onclick="unLeakProject('${item.project.id}')" style="background: #666;">UnLeak</button>` :
                        `<button onclick="leakProject('${item.project.id}')">Leak</button>`
                    }
                </div>
            </div>
        `;
    }).join('');

    document.getElementById('projects').innerHTML = projectsHTML || '<p>No projects found</p>';
}

async function changePage(direction) {
    const username = currentPage.currentUsername;
    if (!username) return;

    const cursor = direction === 'next' ? currentPage.after : currentPage.before;
    const params = new URLSearchParams();
    if (direction === 'next') {
        params.append('after', cursor);
    } else {
        params.append('before', cursor);
    }
    params.append('first', '10');

    try {
        const response = await fetch(`/api/v1/users/${username}/projects?${params}`);
        const data = await response.json();

        currentPage.before = data.projects.meta.start_cursor;
        currentPage.after = data.projects.meta.end_cursor;

        document.getElementById('prevPage').disabled = !data.projects.meta.has_previous_page;
        document.getElementById('nextPage').disabled = !data.projects.meta.has_next_page;

        displayProjects(data.projects);
    } catch (error) {
        console.error('Error:', error);
    }
}

// Initialize blocked users and leaked projects on page load
loadBlockedUsers();
loadLeakedProjects().then(() => {
    showHome();
});

// Expose functions to global scope for inline onclick handlers in index.html
// (module scope functions are not automatically globals)
window.showHome = showHome;
window.showUnpublished = showUnpublished;
window.searchUser = searchUser;
window.leakProject = leakProject;
window.unLeakProject = unLeakProject;
window.downloadProject = downloadProject;
window.changePage = changePage;
window.toggleBlockList = toggleBlockList;
window.addBlockedUser = addBlockedUser;
window.removeBlockedUser = removeBlockedUser;