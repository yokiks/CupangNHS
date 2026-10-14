const STATUS_LABELS = {
  pending: 'Pending',
  read: 'Read',
  in_review: 'In Progress',
  resolved: 'Resolved',
  deleted: 'Deleted',
}

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;')

const escapedOrPlaceholder = (value, placeholder) => value ? escapeHtml(value) : `<em>${placeholder}</em>`
const formatDate = (value, withTime = true) => {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return escapeHtml(value)
  return escapeHtml(date.toLocaleString([], withTime ? undefined : { dateStyle: 'medium' }))
}
const titleCase = (value) => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
const listOrPlaceholder = (items, render, placeholder = 'None recorded') =>
  items?.length ? items.map(render).join('') : `<p class="muted"><em>${placeholder}</em></p>`

/**
 * Opens a new browser window with a print-friendly report rendered from
 * server-persisted data. Called from CounselorReviewPanel after save.
 */
export function openPrintableReport(data, counselorName) {
  if (!data) return false

  const { concern, student, report, statusHistory, files, involvedStudents } = data
  const assessment = data.assessment
  const assignment = data.assignment
  const procedures = data.procedures || []
  const interventions = data.interventions || []
  const referrals = data.referrals || []
  const coordination = data.coordination || []
  const followUps = data.followUps || []
  const closure = data.closure
  const safetyResponses = concern.intakeDetails?.safetyResponses || {}
  const urgentIndicators = data.urgentAlert?.triggeringIndicators || assessment?.immediateDangerIndicators || []

  const reportHtml = `
    <html>
      <head>
        <title>Concern Report - ${escapeHtml(concern.title)}</title>
        <style>
          @page { size: A4; margin: 1cm; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            font-family: Arial, sans-serif;
            padding: 40px;
            margin: 0 auto;
            font-size: 12px;
            line-height: 1.5;
            max-width: 1200px;
          }
          .header {
            text-align: center;
            border-bottom: 3px solid #16a34a;
            padding-bottom: 10px;
            margin-bottom: 20px;
          }
          .header h1 { color: #16a34a; font-size: 24px; margin: 5px 0; }
          .header p { margin: 5px 0; font-size: 12px; }
          .section { margin: 15px 0; page-break-inside: avoid; }
          .section-title {
            background-color: #16a34a;
            color: white;
            padding: 8px 12px;
            font-weight: bold;
            font-size: 14px;
            margin-bottom: 8px;
          }
          .info-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 8px 15px;
            margin-bottom: 10px;
          }
          .info-row {
            display: flex;
            gap: 10px;
            padding: 6px 0;
            border-bottom: 1px solid #eee;
          }
          .info-label {
            font-weight: bold;
            color: #047857;
            min-width: 150px;
            font-size: 12px;
          }
          .info-value { flex: 1; font-size: 12px; }
          .description-box {
            border: 1px solid #ddd;
            padding: 10px;
            background-color: #f9f9f9;
            margin: 10px 0;
            font-size: 12px;
            white-space: pre-wrap;
          }
          .timeline-item {
            padding: 8px;
            border-left: 3px solid #16a34a;
            margin-left: 15px;
            margin-bottom: 8px;
            font-size: 12px;
          }
          .content-box {
            border: 1px solid #ddd;
            padding: 10px;
            margin: 10px 0;
            min-height: 40px;
            background-color: #fafafa;
            font-size: 12px;
            white-space: pre-wrap;
          }
          .signature-section {
            margin-top: 20px;
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 30px;
          }
          .signature-line {
            border-top: 2px solid #000;
            margin-top: 40px;
            padding-top: 5px;
            text-align: center;
            font-size: 12px;
          }
          .file-item {
            padding: 5px;
            background-color: #f0f0f0;
            margin: 5px 0;
            font-size: 11px;
          }
          .attachment-img {
            max-width: 100%;
            max-height: 400px;
            margin: 8px 0;
            border: 1px solid #ddd;
            border-radius: 4px;
            page-break-inside: avoid;
          }
          .footer-note {
            margin-top: 20px;
            text-align: center;
            color: #666;
            font-size: 12px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
          .muted { color: #666; margin: 6px 0; }
          .notice { border: 2px solid #b91c1c; background: #fef2f2; color: #7f1d1d; padding: 10px 12px; margin: 12px 0; font-weight: 700; }
          .warning { border: 1px solid #f59e0b; background: #fffbeb; padding: 8px 10px; margin: 8px 0; }
          .workflow-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
          .workflow-table th, .workflow-table td { border: 1px solid #ddd; padding: 6px 7px; vertical-align: top; text-align: left; }
          .workflow-table th { background: #ecfdf5; color: #065f46; }
          .badge { display: inline-block; border-radius: 999px; padding: 3px 8px; background: #ecfdf5; color: #065f46; font-weight: 700; }
          @media print {
            body { padding: 20px; }
            button, .no-print { display: none !important; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="position:fixed;top:15px;right:15px;z-index:1000;display:flex;gap:8px">
          <button onclick="window.print()" style="padding:8px 15px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;background:#16a34a;color:white">Print</button>
          <button onclick="window.close()" style="padding:8px 15px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;background:#dc2626;color:white">Close</button>
        </div>

        <div class="header">
          <h1>INTERNAL STUDENT CONCERN REPORT</h1>
          <p><strong>Report ID:</strong> CR-${escapeHtml(concern.id)}-${new Date().getFullYear()} | <strong>Generated:</strong> ${formatDate(new Date())}</p>
        </div>
        <div class="notice">CONFIDENTIAL — Authorized guidance personnel only. Do not distribute, download, or disclose this report outside the approved case process.</div>

        <div class="section">
          <div class="section-title">I. STUDENT INFORMATION</div>
          <div class="info-grid">
            <div class="info-row">
              <div class="info-label">Student Name:</div>
              <div class="info-value">${escapeHtml(student.firstName)} ${escapeHtml(student.lastName)}</div>
            </div>
            <div class="info-row">
              <div class="info-label">Student ID/LRN:</div>
              <div class="info-value">${escapeHtml(student.lrn || 'N/A')}</div>
            </div>
            <div class="info-row">
              <div class="info-label">Grade/Section:</div>
              <div class="info-value">${escapeHtml(student.gradeLevel && student.section ? student.gradeLevel + ' - ' + student.section : 'N/A')}</div>
            </div>
            <div class="info-row">
              <div class="info-label">Date Submitted:</div>
              <div class="info-value">${formatDate(concern.createdAt, false)}</div>
            </div>
          </div>
        </div>

        <div class="section">
          <div class="section-title">II. CASE WORKFLOW SUMMARY</div>
          <div class="info-grid">
            <div class="info-row"><div class="info-label">School Year:</div><div class="info-value">${escapedOrPlaceholder(concern.schoolYear?.label, 'Not assigned')}</div></div>
            <div class="info-row"><div class="info-label">Current Status:</div><div class="info-value"><span class="badge">${escapeHtml(titleCase(concern.status))}</span></div></div>
            <div class="info-row"><div class="info-label">Lifecycle Stage:</div><div class="info-value">${escapedOrPlaceholder(titleCase(concern.lifecycleStage), 'Not recorded')}</div></div>
            <div class="info-row"><div class="info-label">Record State:</div><div class="info-value">${escapeHtml(titleCase(concern.recordState || 'active'))}</div></div>
            <div class="info-row"><div class="info-label">Severity:</div><div class="info-value">${escapedOrPlaceholder(titleCase(assessment?.severity), 'Not assessed')}</div></div>
            <div class="info-row"><div class="info-label">Confidentiality:</div><div class="info-value">${escapedOrPlaceholder(titleCase(assessment?.confidentialityLevel), 'Standard')}</div></div>
            <div class="info-row"><div class="info-label">Current Owner:</div><div class="info-value">${escapedOrPlaceholder(assignment?.name, 'Not assigned')}</div></div>
            <div class="info-row"><div class="info-label">Response Due:</div><div class="info-value">${formatDate(assessment?.responseDueAt)}</div></div>
          </div>
          ${assessment ? `<div class="content-box"><strong>Assessment summary:</strong> ${escapedOrPlaceholder(assessment.summary, 'No summary recorded')}<br><strong>Rationale:</strong> ${escapedOrPlaceholder(assessment.severityRationale, 'No rationale recorded')}<br><strong>Assessed:</strong> ${formatDate(assessment.assessedAt)} by ${escapeHtml(assessment.assessorName || 'Unknown')}</div>` : '<div class="content-box"><em>No structured assessment recorded.</em></div>'}
        </div>

        <div class="section">
          <div class="section-title" style="background-color:#b91c1c">III. SAFETY AND URGENCY REVIEW</div>
          ${data.urgentAlert ? `<div class="warning"><strong>Urgent safety alert:</strong> ${data.urgentAlert.acknowledged ? 'Acknowledged' : 'Awaiting acknowledgement'} (${formatDate(data.urgentAlert.alertedAt)}).</div>` : ''}
          <div class="info-grid">
            <div class="info-row"><div class="info-label">Immediate action required:</div><div class="info-value">${concern.intakeDetails?.immediateActionRequired ? 'Yes' : 'No'}</div></div>
            <div class="info-row"><div class="info-label">Safety review completed:</div><div class="info-value">${assessment?.safetyReviewCompleted ? 'Yes' : 'No / not recorded'}</div></div>
            <div class="info-row"><div class="info-label">Incident location:</div><div class="info-value">${escapedOrPlaceholder(concern.intakeDetails?.incidentLocation, 'Not recorded')}</div></div>
            <div class="info-row"><div class="info-label">Incident time:</div><div class="info-value">${formatDate(concern.intakeDetails?.incidentOccurredAt)}</div></div>
          </div>
          ${urgentIndicators.length ? `<div class="content-box"><strong>Triggered indicators:</strong> ${urgentIndicators.map(item => escapeHtml(typeof item === 'string' ? item : JSON.stringify(item))).join(', ')}</div>` : ''}
          <table class="workflow-table"><tr><th>Screening item</th><th>Response</th></tr>${Object.entries(safetyResponses).map(([key, value]) => `<tr><td>${escapeHtml(titleCase(key))}</td><td>${escapeHtml(value || 'Not answered')}</td></tr>`).join('')}</table>
        </div>

        ${involvedStudents && involvedStudents.length > 0
          ? `<div class="section">
              <div class="section-title" style="background-color:#ea580c">INVOLVED STUDENTS</div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;margin:8px 0">
                ${involvedStudents.map(s => `<span style="display:inline-block;padding:4px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:999px;font-size:12px;color:#9a3412;font-weight:600">${escapeHtml(s.firstName)} ${escapeHtml(s.lastName)}${s.lrn ? ' (' + escapeHtml(s.lrn) + ')' : ''}</span>`).join('')}
              </div>
            </div>`
          : ''
        }

        <div class="section">
          <div class="section-title">IV. CONCERN DETAILS</div>
          <div class="info-row">
            <div class="info-label">Title:</div>
            <div class="info-value"><strong>${escapeHtml(concern.title)}</strong></div>
          </div>
          ${concern.otherCategoryDetail ? `<div class="info-row"><div class="info-label">Specified as:</div><div class="info-value">${escapeHtml(concern.otherCategoryDetail)}</div></div>` : ''}
          <div class="description-box"><strong>Description:</strong> ${escapeHtml(concern.description)}</div>
          ${files && files.length > 0
            ? `<div style="margin-top:10px;font-size:12px">
                <strong>Attached Files (${files.length}):</strong>
                ${files.map(f => {
                  return `<div class="file-item">${escapeHtml(f.name)}</div>`
                }).join('')}
              </div>`
            : '<p style="font-size:12px;margin:10px 0"><em>No files attached</em></p>'
          }
        </div>

        <div class="section">
          <div class="section-title">V. STATUS TIMELINE</div>
          ${statusHistory && statusHistory.length > 0
            ? statusHistory.map(h => `
                <div class="timeline-item">
                   <strong style="text-transform:capitalize">${escapeHtml(h.newStatus.replace('_', ' '))}</strong>
                   ${h.oldStatus ? '<span style="color:#666"> (from ' + escapeHtml(h.oldStatus.replace('_', ' ')) + ')</span>' : ''}
                   <br>${formatDate(h.timestamp)} &mdash; by ${escapeHtml(h.changedBy || 'System')}
                </div>
              `).join('')
            : `<div class="timeline-item">
                <strong>Submitted</strong><br>${formatDate(concern.createdAt)}
              </div>`
          }
        </div>

        <div class="section">
          <div class="section-title">VI. COUNSELOR NOTES / REMARKS</div>
          <div class="content-box">${escapedOrPlaceholder(report?.adminNotes, 'No notes recorded')}</div>
        </div>

        <div class="section">
          <div class="section-title">VII. SUMMARY OF FINDINGS</div>
          <div class="content-box">${escapedOrPlaceholder(report?.findings, 'No findings recorded')}</div>
        </div>

        <div class="section">
          <div class="section-title">VIII. RECOMMENDATIONS / ACTIONS</div>
          <div class="content-box">${escapedOrPlaceholder(report?.recommendations, 'No recommendations recorded')}</div>
        </div>

        <div class="section">
          <div class="section-title">IX. CLOSING REMARKS</div>
          <div class="content-box">${escapedOrPlaceholder(report?.closingRemarks, 'No closing remarks')}</div>
        </div>

        <div class="section">
          <div class="section-title">X. APPLICABLE PROCEDURES</div>
          <table class="workflow-table"><tr><th>Procedure</th><th>Reference</th><th>Decision</th><th>Reason</th></tr>
            ${listOrPlaceholder(procedures, p => `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.referenceCode || '—')}</td><td>${escapeHtml(titleCase(p.decision))}</td><td>${escapeHtml(p.decisionReason || '—')}</td></tr>`, 'No procedure recorded.')}
          </table>
        </div>

        <div class="section">
          <div class="section-title">XI. STRUCTURED INTERVENTIONS</div>
          <table class="workflow-table"><tr><th>Type / Responsible</th><th>Plan and target outcome</th><th>Status</th><th>Dates / Outcome</th></tr>
            ${listOrPlaceholder(interventions, item => `<tr><td><strong>${escapeHtml(item.type)}</strong><br>${escapeHtml(item.responsibleName)}</td><td>${escapeHtml(item.plan)}<br><strong>Target:</strong> ${escapeHtml(item.targetOutcome)}</td><td>${escapeHtml(titleCase(item.status))}</td><td>${formatDate(item.startedAt, false)} – ${formatDate(item.completedAt, false)}<br>${escapeHtml(item.outcome || 'No outcome recorded')}</td></tr>`, 'No structured interventions recorded.')}
          </table>
        </div>

        <div class="section">
          <div class="section-title">XII. REFERRALS AND COORDINATION</div>
          <table class="workflow-table"><tr><th>Type / Destination</th><th>Urgency / Status</th><th>Date</th><th>Outcome / Next action</th></tr>
            ${listOrPlaceholder(referrals, item => `<tr><td>${escapeHtml(titleCase(item.destinationType))}<br><strong>${escapeHtml(item.destinationName)}</strong></td><td>${escapeHtml(titleCase(item.urgency))}<br>${escapeHtml(titleCase(item.status))}</td><td>${formatDate(item.referredAt, false)}</td><td>${escapeHtml(item.outcome || '—')}<br>${escapeHtml(item.nextAction || '—')}</td></tr>`, 'No referrals recorded.')}
          </table>
          <table class="workflow-table"><tr><th>Coordination</th><th>Contact</th><th>Delivery</th><th>Outcome / Agreed action</th></tr>
            ${listOrPlaceholder(coordination, item => `<tr><td>${escapeHtml(titleCase(item.coordinationType))}</td><td>${escapeHtml(item.personContacted)}<br>${escapeHtml(item.contactMethod)}</td><td>${escapeHtml(titleCase(item.deliveryStatus))}<br>${formatDate(item.coordinatedAt, false)}</td><td>${escapeHtml(item.outcome || '—')}<br>${escapeHtml(item.agreedAction || '—')}</td></tr>`, 'No coordination record.')}
          </table>
        </div>

        <div class="section">
          <div class="section-title">XIII. FOLLOW-UP RECORDS</div>
          <table class="workflow-table"><tr><th>Owner / Contact type</th><th>Due / Completed</th><th>Status</th><th>Progress / Remaining risk / Next action</th></tr>
            ${listOrPlaceholder(followUps, item => `<tr><td>${escapeHtml(item.ownerName || 'Unassigned')}<br>${escapeHtml(item.contactType || '—')}</td><td>${formatDate(item.dueAt, false)} / ${formatDate(item.completedAt, false)}</td><td>${escapeHtml(titleCase(item.status))}</td><td>${escapeHtml(item.progressOutcome || '—')}<br><strong>Risk:</strong> ${escapeHtml(item.remainingRisk || '—')}<br><strong>Next:</strong> ${escapeHtml(item.nextAction || '—')}</td></tr>`, 'No follow-up records.')}
          </table>
        </div>

        ${closure ? `<div class="section"><div class="section-title">XIV. CLOSURE DISPOSITION</div><div class="content-box"><strong>Reason:</strong> ${escapeHtml(closure.closureReason)}<br><strong>Outcome:</strong> ${escapeHtml(closure.caseOutcome)}<br><strong>Residual risk:</strong> ${escapeHtml(closure.residualRisk)}<br><strong>Intervention disposition:</strong> ${escapeHtml(closure.interventionDisposition)}<br><strong>Referral disposition:</strong> ${escapeHtml(closure.referralDisposition)}<br><strong>Follow-up disposition:</strong> ${escapeHtml(closure.followUpDisposition)}<br><strong>Closed by:</strong> ${escapeHtml(closure.closedByName)} on ${formatDate(closure.closedAt)}</div></div>` : ''}

        <div class="signature-section">
          <div>
            <div class="signature-line">
              Guidance Counselor<br>
              <strong>${escapeHtml(counselorName || '')}</strong>
            </div>
          </div>
          <div>
            <div class="signature-line">
              Date<br>
              <strong>${formatDate(new Date(), false)}</strong>
            </div>
          </div>
        </div>

        <div class="footer-note">
          <p><strong>CONFIDENTIAL DOCUMENT</strong> - This report contains sensitive student information</p>
        </div>
      </body>
    </html>
  `

  const reportWindow = window.open('', '_blank')
  if (!reportWindow) return false
  reportWindow.document.write(reportHtml)
  reportWindow.document.close()
  return true
}

/**
 * Opens a new browser window with the overall concerns summary report.
 */
export function openOverallReport(data) {
  if (!data) return false

  const categoryLabels = new Map((data.concerns || []).map(concern => [
    concern.category,
    concern.categoryLabel || concern.category.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
  ]))

  const reportHtml = `
    <html>
      <head>
        <title>Overall Concerns Report - ${new Date().toLocaleDateString()}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; max-width: 1200px; margin: 0 auto; }
          h1 { color: #16a34a; border-bottom: 3px solid #16a34a; padding-bottom: 10px; }
          h2 { color: #047857; margin-top: 30px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
          th { background-color: #16a34a; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .stats { margin: 20px 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; }
          .stat-box { padding: 15px; border: 2px solid #16a34a; border-radius: 8px; text-align: center; }
          .stat-box strong { display: block; font-size: 14px; color: #666; margin-bottom: 5px; }
          .stat-box .number { font-size: 28px; font-weight: bold; color: #16a34a; }
          .header { text-align: center; margin-bottom: 30px; }
          .footer { margin-top: 50px; text-align: center; color: #666; font-size: 12px; }
          @media print { body { padding: 20px; } button, .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="no-print" style="position:fixed;top:15px;right:15px;z-index:1000;display:flex;gap:8px">
          <button onclick="window.print()" style="padding:8px 15px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;background:#16a34a;color:white">Print</button>
          <button onclick="window.close()" style="padding:8px 15px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;background:#dc2626;color:white">Close</button>
        </div>

        <div class="header">
          <h1>STUDENT CONCERNS - OVERALL SYSTEM REPORT</h1>
          <p><strong>Generated:</strong> ${new Date(data.generatedAt).toLocaleString()}</p>
        </div>

        <div class="stats">
          <div class="stat-box"><strong>Total Concerns</strong><div class="number">${data.summary.total}</div></div>
          <div class="stat-box"><strong>Pending</strong><div class="number">${data.summary.byStatus.pending || 0}</div></div>
          <div class="stat-box"><strong>Read</strong><div class="number">${data.summary.byStatus.read || 0}</div></div>
          <div class="stat-box"><strong>In Progress</strong><div class="number">${data.summary.byStatus.in_review || 0}</div></div>
          <div class="stat-box"><strong>Resolved</strong><div class="number">${data.summary.byStatus.resolved || 0}</div></div>
        </div>

        <h2>Category Breakdown</h2>
        <table>
          <tr><th>Category</th><th>Count</th></tr>
          ${Object.entries(data.summary.byCategory || {}).map(([key, count]) => `
            <tr><td>${escapeHtml(categoryLabels.get(key) || key)}</td><td>${Number(count) || 0}</td></tr>
          `).join('') || '<tr><td colspan="2">No concerns</td></tr>'}
        </table>

        <h2>All Concerns</h2>
        <table>
          <tr><th>ID</th><th>Title</th><th>Reported By</th><th>Involved Students</th><th>Category</th><th>Status</th><th>Date</th></tr>
          ${data.concerns.map(c => `
            <tr>
              <td>${c.id}</td>
              <td>${escapeHtml(c.title)}</td>
              <td>${escapeHtml(c.firstName)} ${escapeHtml(c.lastName)}</td>
              <td>${c.involvedStudents && c.involvedStudents.length > 0 ? c.involvedStudents.map(s => `${escapeHtml(s.firstName)} ${escapeHtml(s.lastName)}`).join(', ') : '-'}</td>
              <td>${escapeHtml(c.categoryLabel || c.category)}</td>
              <td>${escapeHtml(c.status)}</td>
              <td>${new Date(c.createdAt).toLocaleDateString()}</td>
            </tr>
          `).join('')}
        </table>

        <div class="footer">
          <p><strong>Confidential Document</strong></p>
          <p>This is a system-generated report</p>
        </div>
      </body>
    </html>
  `

  const reportWindow = window.open('', '_blank')
  if (!reportWindow) return false
  reportWindow.document.write(reportHtml)
  reportWindow.document.close()
  reportWindow.print()
  return true
}
