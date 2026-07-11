const emailListEl = document.getElementById('email-list');
const inboxStatusEl = document.getElementById('inbox-status');
const emailDetailEl = document.getElementById('email-detail');
const refreshBtn = document.getElementById('refresh-btn');
const selectAllCheckboxEl = document.getElementById('select-all-checkbox');
const senderFilterSelectEl = document.getElementById('sender-filter-select');
const keywordFilterInputEl = document.getElementById('keyword-filter-input');
const keywordApplyBtn = document.getElementById('keyword-apply-btn');
const selectedCountEl = document.getElementById('selected-count');
const markReadBtn = document.getElementById('mark-read-btn');
const markUnreadBtn = document.getElementById('mark-unread-btn');
const archiveBtn = document.getElementById('archive-btn');
const deleteBtn = document.getElementById('delete-btn');
const prevPageBtn = document.getElementById('prev-page-btn');
const nextPageBtn = document.getElementById('next-page-btn');
const pageIndicatorEl = document.getElementById('page-indicator');
const AUTO_REFRESH_MS = 30 * 1000;
const PAGE_SIZE = 20;

let selectedEmailId = null;
let selectedEmailIds = new Set();
let currentPage = 1;
let hasNextPage = false;
let currentSenderFilter = '';
let currentKeywordFilter = '';

function updatePaginationUi() {
    pageIndicatorEl.textContent = `Page ${currentPage}`;
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = !hasNextPage;
}

function getSelectedIds() {
    return Array.from(selectedEmailIds);
}

function setBulkActionsEnabled(enabled) {
    markReadBtn.disabled = !enabled;
    markUnreadBtn.disabled = !enabled;
    archiveBtn.disabled = !enabled;
    deleteBtn.disabled = !enabled;
}

function updateSelectionUi() {
    const selectedCount = selectedEmailIds.size;
    selectedCountEl.textContent = `${selectedCount} selected`;
    setBulkActionsEnabled(selectedCount > 0);

    const visibleItems = Array.from(emailListEl.querySelectorAll('.email-item'));
    if (!visibleItems.length) {
        selectAllCheckboxEl.checked = false;
        selectAllCheckboxEl.indeterminate = false;
        updatePaginationUi();
        return;
    }

    const checkedCount = visibleItems.reduce((count, item) => {
        return count + (selectedEmailIds.has(item.dataset.emailId) ? 1 : 0);
    }, 0);

    selectAllCheckboxEl.checked = checkedCount > 0 && checkedCount === visibleItems.length;
    selectAllCheckboxEl.indeterminate = checkedCount > 0 && checkedCount < visibleItems.length;
    updatePaginationUi();
}

function clearSelection() {
    selectedEmailIds = new Set();
    updateSelectionUi();
}

async function loadSenderFilterOptions() {
    try {
        const response = await fetch('/api/senders');
        if (!response.ok) {
            throw new Error(`Failed to load senders (${response.status})`);
        }

        const senders = await response.json();
        const previousValue = senderFilterSelectEl.value;
        senderFilterSelectEl.innerHTML = '<option value="">All senders</option>';

        senders.forEach((entry) => {
            const option = document.createElement('option');
            option.value = entry.sender;
            option.textContent = `${entry.sender} (${entry.emailCount})`;
            senderFilterSelectEl.appendChild(option);
        });

        const stillExists = Array.from(senderFilterSelectEl.options).some((option) => option.value === previousValue);
        senderFilterSelectEl.value = stillExists ? previousValue : '';
        currentSenderFilter = senderFilterSelectEl.value;
    } catch (error) {
        console.error('Failed to load sender filters:', error);
    }
}

async function updateStatusForSelected(status) {
    const ids = getSelectedIds();
    if (!ids.length) return;

    const response = await fetch('/api/emails/status', {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ids, status })
    });

    if (!response.ok) {
        throw new Error(`Failed to update status (${response.status})`);
    }
}

async function archiveSelectedEmails() {
    const ids = getSelectedIds();
    if (!ids.length) return;

    const results = await Promise.allSettled(
        ids.map((id) => fetch(`/api/emails/${encodeURIComponent(id)}/archive`, { method: 'PATCH' }))
    );

    const failed = results.filter((result) => {
        if (result.status !== 'fulfilled') return true;
        return !result.value.ok;
    });

    if (failed.length > 0) {
        throw new Error(`Archived ${ids.length - failed.length}/${ids.length} email(s)`);
    }
}

async function deleteSelectedEmails() {
    const ids = getSelectedIds();
    if (!ids.length) return;

    const response = await fetch('/api/emails', {
        method: 'DELETE',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ids })
    });

    if (!response.ok) {
        throw new Error(`Failed to delete emails (${response.status})`);
    }
}

async function runBulkAction(action, successMessage) {
    try {
        await action();
        inboxStatusEl.textContent = successMessage;
        clearSelection();
        await fetchInbox();
    } catch (error) {
        inboxStatusEl.textContent = `Bulk action failed: ${error.message}`;
    }
}

function formatDate(dateValue) {
    if (!dateValue) return 'Unknown date';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return String(dateValue);
    return date.toLocaleString();
}

function escapeHtml(value) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return String(value ?? '').replace(/[&<>"']/g, char => map[char]);
}

function decodeBase64ToUint8Array(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function createAttachmentDownloadLink(attachment, index) {
    const safeFileName = attachment.filename || `attachment-${index + 1}`;
    const mimeType = attachment.contentType || 'application/octet-stream';
    const bytes = decodeBase64ToUint8Array(attachment.content || '');
    const blob = new Blob([bytes], { type: mimeType });
    const blobUrl = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = safeFileName;
    link.textContent = `Download ${safeFileName}`;
    link.className = 'attachment-link';

    link.addEventListener('click', () => {
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    });

    return link;
}

function renderEmailDetail(email) {
    const hasHtml = Boolean(email.html && String(email.html).trim());
    const attachments = Array.isArray(email.attachments) ? email.attachments : [];

    emailDetailEl.classList.remove('empty-state');
    emailDetailEl.innerHTML = `
        <div class="detail-row"><span class="detail-label">From:</span>${escapeHtml(email.from || '')}</div>
        <div class="detail-row"><span class="detail-label">To:</span>${escapeHtml(email.to || '')}</div>
        <div class="detail-row"><span class="detail-label">Subject:</span>${escapeHtml(email.subject || '(No subject)')}</div>
        <div class="detail-row"><span class="detail-label">Date:</span>${escapeHtml(formatDate(email.date))}</div>
        <section class="email-body">
            <h3>Body</h3>
            <div class="email-body-content" id="email-body-content"></div>
        </section>
        <section class="attachments" id="attachments-block">
            <h3>Attachments (${attachments.length})</h3>
            <ul id="attachments-list"></ul>
        </section>
    `;

    const bodyContainer = document.getElementById('email-body-content');
    if (hasHtml) {
        bodyContainer.innerHTML = email.html;
    } else {
        bodyContainer.textContent = email.text || '(No body content)';
    }

    const attachmentsBlock = document.getElementById('attachments-block');
    const attachmentsList = document.getElementById('attachments-list');

    if (!attachments.length) {
        attachmentsBlock.innerHTML = '<h3>Attachments (0)</h3><p>No attachments.</p>';
        return;
    }

    attachments.forEach((attachment, index) => {
        const item = document.createElement('li');
        const link = createAttachmentDownloadLink(attachment, index);
        const meta = document.createElement('div');
        meta.className = 'attachment-meta';
        meta.textContent = `${attachment.contentType || 'unknown type'} · ${attachment.size || 0} bytes`;

        item.appendChild(link);
        item.appendChild(meta);
        attachmentsList.appendChild(item);
    });
}

async function fetchEmailDetail(emailId) {
    try {
        emailDetailEl.classList.remove('empty-state');
        emailDetailEl.textContent = 'Loading full email...';

        await fetch(`/api/emails/${encodeURIComponent(emailId)}/read`, {
            method: 'PATCH'
        });

        const response = await fetch(`/api/emails/${encodeURIComponent(emailId)}`);
        if (!response.ok) {
            throw new Error(`Failed to fetch email detail (${response.status})`);
        }

        const email = await response.json();
        renderEmailDetail(email);

        const activeItem = emailListEl.querySelector(`.email-item[data-email-id="${CSS.escape(emailId)}"]`);
        if (activeItem) {
            activeItem.classList.remove('unread');
            const unreadBadge = activeItem.querySelector('.unread-badge');
            if (unreadBadge) {
                unreadBadge.remove();
            }
        }
    } catch (error) {
        emailDetailEl.classList.remove('empty-state');
        emailDetailEl.textContent = `Could not load email detail: ${error.message}`;
    }
}

function renderInboxList(emails) {
    emailListEl.innerHTML = '';

    if (!emails.length) {
        inboxStatusEl.textContent = 'Inbox is empty.';
        emailDetailEl.classList.add('empty-state');
        emailDetailEl.textContent = 'No emails to display yet.';
        return;
    }

    inboxStatusEl.textContent = `${emails.length} email(s) in inbox.`;

    emails.forEach(email => {
        const item = document.createElement('li');
        item.className = 'email-item';
        item.dataset.emailId = email.id;
        if ((email.status || 'unread') === 'unread') {
            item.classList.add('unread');
        }

        if (email.id === selectedEmailId) {
            item.classList.add('active');
        }

        item.innerHTML = `
            <div class="email-row-top">
                <input class="email-select-checkbox" type="checkbox" aria-label="Select email ${escapeHtml(email.subject || email.id)}" ${selectedEmailIds.has(email.id) ? 'checked' : ''}>
                <div class="email-subject">${escapeHtml(email.subject || '(No subject)')}</div>
            </div>
            <div class="email-meta">From: ${escapeHtml(email.from || '')}</div>
            <div class="email-meta">To: ${escapeHtml(email.to || '')}</div>
            <div class="email-meta">${escapeHtml(formatDate(email.date))}</div>
            ${(email.status || 'unread') === 'unread' ? '<span class="unread-badge">Unread</span>' : ''}
            ${email.hasAttachments ? '<span class="badge">Has attachments</span>' : ''}
        `;

        const checkboxEl = item.querySelector('.email-select-checkbox');
        checkboxEl.addEventListener('click', (event) => {
            event.stopPropagation();
        });

        checkboxEl.addEventListener('change', (event) => {
            if (event.target.checked) {
                selectedEmailIds.add(email.id);
            } else {
                selectedEmailIds.delete(email.id);
            }
            updateSelectionUi();
        });

        item.addEventListener('click', () => {
            const activeItem = emailListEl.querySelector('.email-item.active');
            if (activeItem) {
                activeItem.classList.remove('active');
            }
            item.classList.add('active');

            selectedEmailId = email.id;
            fetchEmailDetail(email.id);
        });

        emailListEl.appendChild(item);
    });

    updateSelectionUi();
}

async function fetchInbox() {
    inboxStatusEl.textContent = 'Loading emails...';
    emailListEl.innerHTML = '';

    try {
        const query = new URLSearchParams({
            page: String(currentPage),
            limit: String(PAGE_SIZE),
            order: 'desc'
        });
        if (currentSenderFilter) {
            query.set('sender', currentSenderFilter);
        }
        if (currentKeywordFilter) {
            query.set('keyword', currentKeywordFilter);
        }
        const response = await fetch(`/api/emails?${query.toString()}`);
        if (!response.ok) {
            throw new Error(`Failed to fetch inbox (${response.status})`);
        }

        const emails = await response.json();
        hasNextPage = emails.length === PAGE_SIZE;

        if (!emails.length && currentPage > 1) {
            currentPage -= 1;
            await fetchInbox();
            return;
        }

        const visibleIds = new Set(emails.map((email) => email.id));
        selectedEmailIds = new Set(
            Array.from(selectedEmailIds).filter((id) => visibleIds.has(id))
        );
        renderInboxList(emails);

        if (!emails.length) {
            hasNextPage = false;
            selectedEmailId = null;
            updatePaginationUi();
            return;
        }

        const selectedStillExists = selectedEmailId && emails.some((email) => email.id === selectedEmailId);

        if (selectedStillExists) {
            fetchEmailDetail(selectedEmailId);
            return;
        }

        if (emails.length) {
            selectedEmailId = emails[0].id;
            const firstItem = emailListEl.querySelector('.email-item');
            if (firstItem) {
                firstItem.classList.add('active');
            }
            fetchEmailDetail(selectedEmailId);
        }

        updatePaginationUi();
    } catch (error) {
        hasNextPage = false;
        updatePaginationUi();
        inboxStatusEl.textContent = `Could not load inbox: ${error.message}`;
        emailDetailEl.classList.remove('empty-state');
        emailDetailEl.textContent = 'Unable to load emails from the server.';
    }
}

function applySenderFilter(sender) {
    currentSenderFilter = sender;
    currentPage = 1;
    selectedEmailId = null;
    clearSelection();
    fetchInbox();
}

function applyKeywordFilter(keyword) {
    currentKeywordFilter = String(keyword || '').trim();
    currentPage = 1;
    selectedEmailId = null;
    clearSelection();
    fetchInbox();
}

refreshBtn.addEventListener('click', () => {
    selectedEmailId = null;
    clearSelection();
    fetchInbox();
});

senderFilterSelectEl.addEventListener('change', (event) => {
    applySenderFilter(event.target.value);
});

keywordApplyBtn.addEventListener('click', () => {
    applyKeywordFilter(keywordFilterInputEl.value);
});

keywordFilterInputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
        event.preventDefault();
        applyKeywordFilter(keywordFilterInputEl.value);
    }
});

prevPageBtn.addEventListener('click', () => {
    if (currentPage <= 1) return;
    currentPage -= 1;
    selectedEmailId = null;
    clearSelection();
    fetchInbox();
});

nextPageBtn.addEventListener('click', () => {
    if (!hasNextPage) return;
    currentPage += 1;
    selectedEmailId = null;
    clearSelection();
    fetchInbox();
});

selectAllCheckboxEl.addEventListener('change', () => {
    const shouldSelectAll = selectAllCheckboxEl.checked;
    const visibleItems = Array.from(emailListEl.querySelectorAll('.email-item'));

    visibleItems.forEach((item) => {
        const id = item.dataset.emailId;
        const checkboxEl = item.querySelector('.email-select-checkbox');
        if (shouldSelectAll) {
            selectedEmailIds.add(id);
            if (checkboxEl) checkboxEl.checked = true;
        } else {
            selectedEmailIds.delete(id);
            if (checkboxEl) checkboxEl.checked = false;
        }
    });

    updateSelectionUi();
});

markReadBtn.addEventListener('click', () => {
    runBulkAction(
        () => updateStatusForSelected('read'),
        'Selected emails marked as read.'
    );
});

markUnreadBtn.addEventListener('click', () => {
    runBulkAction(
        () => updateStatusForSelected('unread'),
        'Selected emails marked as unread.'
    );
});

archiveBtn.addEventListener('click', () => {
    runBulkAction(
        archiveSelectedEmails,
        'Selected emails archived.'
    );
});

deleteBtn.addEventListener('click', () => {
    runBulkAction(
        deleteSelectedEmails,
        'Selected emails deleted.'
    );
});

updatePaginationUi();
loadSenderFilterOptions().then(() => fetchInbox());
const autoRefreshTimer = setInterval(fetchInbox, AUTO_REFRESH_MS);

window.addEventListener('beforeunload', () => {
    clearInterval(autoRefreshTimer);
});
