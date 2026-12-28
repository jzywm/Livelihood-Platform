/*
   Licensed to the Apache Software Foundation (ASF) under one or more
   contributor license agreements.  See the NOTICE file distributed with
   this work for additional information regarding copyright ownership.
   The ASF licenses this file to You under the Apache License, Version 2.0
   (the "License"); you may not use this file except in compliance with
   the License.  You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
var showControllersOnly = false;
var seriesFilter = "";
var filtersOnlySampleSeries = true;

/*
 * Add header in statistics table to group metrics by category
 * format
 *
 */
function summaryTableHeader(header) {
    var newRow = header.insertRow(-1);
    newRow.className = "tablesorter-no-sort";
    var cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Requests";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 3;
    cell.innerHTML = "Executions";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 7;
    cell.innerHTML = "Response Times (ms)";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Throughput";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 2;
    cell.innerHTML = "Network (KB/sec)";
    newRow.appendChild(cell);
}

/*
 * Populates the table identified by id parameter with the specified data and
 * format
 *
 */
function createTable(table, info, formatter, defaultSorts, seriesIndex, headerCreator) {
    var tableRef = table[0];

    // Create header and populate it with data.titles array
    var header = tableRef.createTHead();

    // Call callback is available
    if(headerCreator) {
        headerCreator(header);
    }

    var newRow = header.insertRow(-1);
    for (var index = 0; index < info.titles.length; index++) {
        var cell = document.createElement('th');
        cell.innerHTML = info.titles[index];
        newRow.appendChild(cell);
    }

    var tBody;

    // Create overall body if defined
    if(info.overall){
        tBody = document.createElement('tbody');
        tBody.className = "tablesorter-no-sort";
        tableRef.appendChild(tBody);
        var newRow = tBody.insertRow(-1);
        var data = info.overall.data;
        for(var index=0;index < data.length; index++){
            var cell = newRow.insertCell(-1);
            cell.innerHTML = formatter ? formatter(index, data[index]): data[index];
        }
    }

    // Create regular body
    tBody = document.createElement('tbody');
    tableRef.appendChild(tBody);

    var regexp;
    if(seriesFilter) {
        regexp = new RegExp(seriesFilter, 'i');
    }
    // Populate body with data.items array
    for(var index=0; index < info.items.length; index++){
        var item = info.items[index];
        if((!regexp || filtersOnlySampleSeries && !info.supportsControllersDiscrimination || regexp.test(item.data[seriesIndex]))
                &&
                (!showControllersOnly || !info.supportsControllersDiscrimination || item.isController)){
            if(item.data.length > 0) {
                var newRow = tBody.insertRow(-1);
                for(var col=0; col < item.data.length; col++){
                    var cell = newRow.insertCell(-1);
                    cell.innerHTML = formatter ? formatter(col, item.data[col]) : item.data[col];
                }
            }
        }
    }

    // Add support of columns sort
    table.tablesorter({sortList : defaultSorts});
}

$(document).ready(function() {

    // Customize table sorter default options
    $.extend( $.tablesorter.defaults, {
        theme: 'blue',
        cssInfoBlock: "tablesorter-no-sort",
        widthFixed: true,
        widgets: ['zebra']
    });

    var data = {"OkPercent": 100.0, "KoPercent": 0.0};
    var dataset = [
        {
            "label" : "FAIL",
            "data" : data.KoPercent,
            "color" : "#FF6347"
        },
        {
            "label" : "PASS",
            "data" : data.OkPercent,
            "color" : "#9ACD32"
        }];
    $.plot($("#flot-requests-summary"), dataset, {
        series : {
            pie : {
                show : true,
                radius : 1,
                label : {
                    show : true,
                    radius : 3 / 4,
                    formatter : function(label, series) {
                        return '<div style="font-size:8pt;text-align:center;padding:2px;color:white;">'
                            + label
                            + '<br/>'
                            + Math.round10(series.percent, -2)
                            + '%</div>';
                    },
                    background : {
                        opacity : 0.5,
                        color : '#000'
                    }
                }
            }
        },
        legend : {
            show : true
        }
    });

    // Creates APDEX table
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.9992599444958372, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [1.0, 500, 1500, "PROD-items"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-oss"], "isController": false}, {"data": [1.0, 500, 1500, "PROFILE-health"], "isController": false}, {"data": [1.0, 500, 1500, "GATEWAY-health"], "isController": false}, {"data": [1.0, 500, 1500, "CRED-merchants"], "isController": false}, {"data": [1.0, 500, 1500, "DELIVERY-health"], "isController": false}, {"data": [1.0, 500, 1500, "TRADE-health"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-pay"], "isController": false}, {"data": [0.9987864077669902, 500, 1500, "MYSQL-select-1"], "isController": false}, {"data": [1.0, 500, 1500, "ACC-captcha"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-realname"], "isController": false}, {"data": [0.991504854368932, 500, 1500, "REDIS-ping"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-llm"], "isController": false}]}, function(index, item){
        switch(index){
            case 0:
                item = item.toFixed(3);
                break;
            case 1:
            case 2:
                item = formatDuration(item);
                break;
        }
        return item;
    }, [[0, 0]], 3);

    // Create statistics table
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 5405, 0, 0.0, 17.052543940795495, 1, 2362, 14.0, 31.0, 46.0, 67.9399999999996, 45.22180017067987, 99.23788383362476, 8.570173012081458], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["PROD-items", 420, 0, 0.0, 53.461904761904776, 31, 325, 47.0, 68.0, 83.89999999999998, 249.29000000000104, 3.534342023326657, 1.7316205010771328, 0.8076523764242557], "isController": false}, {"data": ["STUB-oss", 414, 0, 0.0, 13.876811594202895, 1, 29, 16.0, 18.0, 20.0, 22.0, 3.5205877850910765, 0.8629565762283791, 0.8526423542017451], "isController": false}, {"data": ["PROFILE-health", 414, 0, 0.0, 3.8526570048309177, 2, 24, 3.0, 5.5, 7.0, 12.700000000000045, 3.5193009002269693, 1.040434171965453, 0.7286052645001148], "isController": false}, {"data": ["GATEWAY-health", 414, 0, 0.0, 13.05072463768115, 8, 35, 12.0, 17.0, 19.0, 28.700000000000045, 3.5193009002269693, 0.4674071508113944, 0.7595366200685159], "isController": false}, {"data": ["CRED-merchants", 420, 0, 0.0, 18.440476190476218, 9, 103, 17.5, 24.0, 26.94999999999999, 43.74000000000012, 3.5346989614717814, 1.9939883817811517, 0.8215413601858241], "isController": false}, {"data": ["DELIVERY-health", 417, 0, 0.0, 3.774580335731418, 2, 11, 3.0, 5.0, 6.0, 8.819999999999993, 3.516702227244744, 1.0433044693532472, 0.7280672579842634], "isController": false}, {"data": ["TRADE-health", 420, 0, 0.0, 3.8642857142857125, 2, 25, 3.0, 5.0, 7.0, 11.580000000000041, 3.536186980096319, 1.0386562594719293, 0.732101210723066], "isController": false}, {"data": ["STUB-pay", 414, 0, 0.0, 13.857487922705305, 1, 23, 16.0, 18.5, 20.0, 21.850000000000023, 3.5200789041841323, 0.8593942637168291, 0.8593942637168291], "isController": false}, {"data": ["MYSQL-select-1", 412, 0, 0.0, 10.628640776699028, 5, 755, 7.0, 11.0, 14.0, 48.270000000000095, 3.534933205206305, 0.01726041604104641, 0.0], "isController": false}, {"data": ["ACC-captcha", 420, 0, 0.0, 28.052380952380954, 19, 184, 26.0, 37.0, 43.0, 53.0, 3.5295600655489725, 89.11151893199293, 0.747963412328249], "isController": false}, {"data": ["STUB-realname", 414, 0, 0.0, 14.086956521739124, 1, 24, 16.0, 17.0, 17.0, 21.850000000000023, 3.519630013772465, 0.756170510771428, 0.7630447881420774], "isController": false}, {"data": ["REDIS-ping", 412, 0, 0.0, 30.33737864077669, 8, 2362, 12.0, 19.0, 27.0, 462.0700000000021, 3.5573975737167034, 0.01737010534041359, 0.0], "isController": false}, {"data": ["STUB-llm", 414, 0, 0.0, 14.012077294685984, 1, 23, 16.0, 19.0, 20.0, 22.0, 3.520228559767359, 0.8044272294780879, 0.8697439703331463], "isController": false}]}, function(index, item){
        switch(index){
            // Errors pct
            case 3:
                item = item.toFixed(2) + '%';
                break;
            // Mean
            case 4:
            // Mean
            case 7:
            // Median
            case 8:
            // Percentile 1
            case 9:
            // Percentile 2
            case 10:
            // Percentile 3
            case 11:
            // Throughput
            case 12:
            // Kbytes/s
            case 13:
            // Sent Kbytes/s
                item = item.toFixed(2);
                break;
        }
        return item;
    }, [[0, 0]], 0, summaryTableHeader);

    // Create error table
    createTable($("#errorsTable"), {"supportsControllersDiscrimination": false, "titles": ["Type of error", "Number of errors", "% in errors", "% in all samples"], "items": []}, function(index, item){
        switch(index){
            case 2:
            case 3:
                item = item.toFixed(2) + '%';
                break;
        }
        return item;
    }, [[1, 1]]);

        // Create top5 errors by sampler
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 5405, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
