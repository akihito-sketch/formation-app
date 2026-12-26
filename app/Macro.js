// MacroDroid(スマホの自動化アプリ)に読み込ませる設定を作る。
// LINEの通知のうち、題名か文に group が入るものだけを窓口に送り、返事が OK でなければスマホに知らせる。
function macroFile_(url, key, group) {
  var n = 0, base = Math.floor(Math.random() * 1e12);
  var item = function (type, more) {
    var o = { disableLogging: false, m_SIGUID: -(base * 100 + (++n)), m_classType: type, m_constraintList: [], m_isDisabled: false, m_isOrCondition: false };
    Object.keys(more || {}).forEach(function (k) { o[k] = more[k]; });
    return o;
  };
  var reply = {
    dictionary: { entries: [], isArray: false, variableType: 4, type: 'Dictionary' }, isActionBlockWorkingVar: false, isLocalVar: true, isSecure: false,
    m_booleanValue: false, m_decimalValue: 0.0, m_intValue: 0, m_name: 'reply', m_stringValue: '', m_type: 2, supportsInput: false, supportsOutput: false
  };
  var body = ['NOTE', '@@key', key, '@@title', '{not_title}', '@@text', '{notification}', '@@big', '{not_text_big}', '@@lines', '{not_text_lines}', '@@end'].join('\n');
  return JSON.stringify({
    globalVariables: [],
    macro: {
      disabledTimestamp: 0, exportedActionBlocks: [], forceEvenIfNotEnabledTimestamp: 0, isActionBlock: false, isExtra: false, isFavourite: false,
      lastEditedTimestamp: Date.now(), localVariables: [reply], localVarsAlphabetical: false, m_GUID: -(base * 100 + 99),
      m_actionList: [
        item('HttpRequestAction', { requestConfig: {
          allowAnyCertificate: false, basicAuthEnabled: false, basicAuthPassword: '', basicAuthUsername: '', blockNextAction: true,
          contentBodyDynamicFileName: '', contentBodyFileDisplayName: '', contentBodyFileUri: '', contentBodyFolderDisplayName: '', contentBodyFolderUri: '',
          contentBodySource: 0, contentBodyText: body, contentType: 'text/plain', followRedirects: true, headerParams: [], localFileUri: '', prettifyJson: false,
          queryParams: [], requestTimeOutSeconds: 60, requestType: 1, responseVariableName: 'reply', returnCodeVariableName: '', saveResponseFileName: '',
          saveResponseFolderPathDisplayName: '', saveResponseFolderPathUri: '', saveResponseType: 1, saveReturnCodeToVariable: false, saveReturnHeadersToVariable: false,
          urlToOpen: url, useLocalFileUri: false, useStaticContentBodyFile: true
        } }),
        item('IfConditionAction', { childrenCollapsed: false, dontLogIfConditionIsFalse: false, m_constraintList: [item('MacroDroidVariableConstraint', {
          checkCase: false, dictionaryKeys: { keys: [] }, dictionaryType: 2, enableRegex: false, m_booleanValue: false, m_doubleValue: 0.0, m_intCompareVariable: false,
          m_intGreaterThan: false, m_intLessThan: false, m_intNotEqual: false, m_intValue: 0, m_stringComparisonType: 0, m_stringEqual: true, m_stringValue: 'OK', m_variable: reply
        })] }),
        item('ElseAction', { dontLogIfConditionIsFalse: false }),
        item('NotificationAction', {
          autoExpand: true, blockNextAction: false, disableHtml: true, iconText: '', iconType: 0, m_backgroundColor: -16777216, m_iconBgColor: -3922582,
          m_imagePackageName: 'com.arlosoft.macrodroid', m_imageResourceId: 0, m_imageResourceName: 'ic_report_problem_white_24dp', m_macroGUIDToRun: 0,
          m_notificationChannelType: 1, m_notificationSubject: '試合記録', m_notificationText: 'LINEの連絡を確かめてください: {lv=reply}', m_overwriteExisting: false,
          m_priority: 0, m_ringtoneIndex: 0, m_ringtoneName: '', m_runMacroWhenPressed: false, m_textColor: -1, maintainSpaces: false, notificationActionButtons: [],
          notificationChannelName: '', notificationIdString: '0', notificatonId: 0, preventRemovalByBin: false
        }),
        item('EndIfAction')
      ],
      m_category: '試合記録', m_constraintList: [], m_description: 'LINEの試合の連絡を、試合記録に送ります', m_descriptionOpen: false, m_enabled: true, m_excludeLog: false,
      m_headingColor: -11382190, m_isOrCondition: false, m_name: '試合記録 LINE通知',
      m_triggerList: [item('NotificationTrigger', {
        enableRegex: false, ignoreCase: true, m_applicationNameList: ['LINE'], m_exactMatch: false, m_excludeApps: false, m_excludes: false, m_ignoreOngoing: true,
        m_option: 0, m_packageNameList: ['jp.naver.line.android'], m_soundOption: 0, m_supressMultiples: false, m_textContent: group,
        matchOptionMessage: 0, matchOptionTitle: 0, separateTitleAndMessage: false
      })]
    },
    macroExportVersion: 1
  });
}
